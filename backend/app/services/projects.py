from uuid import uuid4

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, aliased, joinedload, selectinload

from app.clock import as_utc, utcnow
from app.errors import AppError
from app.models import (
    Project,
    ProjectContribution,
    ProjectGroup,
    ProjectGroupMember,
    ProjectGroupSection,
    ProjectResource,
    ProjectSection,
    ProjectMilestone,
    ProjectNote,
    ProjectStatusReport,
    ProjectStatusReportImage,
    ProjectStatusReportPdf,
    ProjectTag,
    Resource,
    ResourceCompany,
    Tag,
    ViewSet,
)
from app.report_images import (
    MAX_IMAGES_PER_REPORT,
    clean_filename,
    path_for_key,
    read_upload,
    sniff_image,
    store_image,
)
from app.report_pdfs import (
    MAX_PDFS_PER_REPORT,
    clean_filename as clean_pdf_filename,
    path_for_key as path_for_pdf_key,
    read_upload as read_pdf_upload,
    sniff_pdf,
    store_pdf,
)
from app.roles import ProjectRole
from app.schemas import (
    AssignmentPatch,
    AssignmentWrite,
    ContributionPatch,
    MoveAssignment,
    ProjectPatch,
    ProjectWrite,
    MilestoneCreate,
    MilestonePatch,
    NoteCreate,
    NotePatch,
    StatusReportCreate,
    StatusReportPatch,
    SubProjectWrite,
)
from app.services.tags import set_project_tags


def _require_project(db: Session, project_id: int) -> Project:
    row = db.get(Project, project_id)
    if row is None:
        raise AppError(404, "Project not found")
    return row


def _reject_inherited(project: Project) -> None:
    if project.parent_id is not None:
        raise AppError(422, "A sub-activity inherits this from its project")


def _reject_archived(db: Session, project: Project) -> None:
    root = _root_of(db, project)
    if project.archived or root.archived:
        raise AppError(422, "Restore the project before editing it.")


def _root_of(db: Session, row: Project) -> Project:
    if row.parent_id is None:
        return row
    parent = db.get(Project, row.parent_id)
    if parent is None:
        return row
    return parent


def _report_owner(db: Session, project_id: int) -> Project:
    return _root_of(db, _require_project(db, project_id))


def _person_options():
    return (
        joinedload(Resource.department),
        joinedload(Resource.designation),
        joinedload(Resource.company_links).joinedload(ResourceCompany.company),
    )


def _companies(person: Resource) -> list[dict]:
    links = sorted(
        person.company_links,
        key=lambda link: (link.company.name.lower(), link.company.id),
    )
    return [
        {"name": link.company.name, "icon": link.company.icon, "email": link.email}
        for link in links
    ]


def _person_fields(person: Resource) -> dict:
    return {
        "resource_id": person.id,
        "name": person.name,
        "email": person.email,
        "department_name": person.department.name,
        "designation_name": None if person.designation is None else person.designation.name,
        "companies": _companies(person),
        "resigned": person.resigned,
    }


def _require_resource(db: Session, resource_id: int) -> Resource:
    row = db.scalar(select(Resource).options(*_person_options()).where(Resource.id == resource_id))
    if row is None:
        raise AppError(404, "Person not found")
    return row


def _resource_project_counts(db: Session, resource_ids: list[int]) -> dict[int, int]:
    if not resource_ids:
        return {}
    rows = db.execute(
        select(ProjectResource.resource_id, func.count())
        .join(Project, Project.id == ProjectResource.project_id)
        .where(
            ProjectResource.resource_id.in_(resource_ids),
            Project.archived.is_(False),
        )
        .group_by(ProjectResource.resource_id)
    ).all()
    return {resource_id: int(count) for resource_id, count in rows}


def _assignment_rows(db: Session, project_id: int) -> list[ProjectResource]:
    return list(
        db.scalars(
            select(ProjectResource)
            .options(
                joinedload(ProjectResource.resource).joinedload(Resource.department),
                joinedload(ProjectResource.resource).joinedload(Resource.designation),
                joinedload(ProjectResource.resource)
                .joinedload(Resource.company_links)
                .joinedload(ResourceCompany.company),
            )
            .where(ProjectResource.project_id == project_id)
            .join(Resource, Resource.id == ProjectResource.resource_id)
            .order_by(func.lower(Resource.name), Resource.id)
        ).unique().all()
    )


def _require_groups(db: Session, group_ids: list[int]) -> None:
    if not group_ids:
        return
    found = set(db.scalars(select(ProjectGroup.id).where(ProjectGroup.id.in_(group_ids))).all())
    if found != set(group_ids):
        raise AppError(404, "View not found")


def _group_map(db: Session, project_ids: list[int]) -> dict[int, list[dict]]:
    result = {project_id: [] for project_id in project_ids}
    if not project_ids:
        return result
    rows = db.execute(
        select(
            ProjectGroupMember.project_id,
            ProjectGroup.id,
            ProjectGroup.name,
            ProjectGroup.kind,
            ProjectGroupMember.section_id,
            ProjectGroupSection.name,
        )
        .join(ProjectGroup, ProjectGroup.id == ProjectGroupMember.group_id)
        .outerjoin(ProjectGroupSection, ProjectGroupSection.id == ProjectGroupMember.section_id)
        .where(ProjectGroupMember.project_id.in_(project_ids))
        .order_by(ProjectGroup.position, func.lower(ProjectGroup.name), ProjectGroup.id)
    ).all()
    for project_id, group_id, name, kind, section_id, section_name in rows:
        result[project_id].append(
            {
                "id": group_id,
                "name": name,
                "kind": kind,
                "section_id": section_id,
                "section_name": section_name,
            }
        )
    return result


def _tag_map(db: Session, project_ids: list[int]) -> dict[int, list[dict]]:
    result = {project_id: [] for project_id in project_ids}
    if not project_ids:
        return result
    rows = db.execute(
        select(ProjectTag.project_id, Tag.id, Tag.name, Tag.title, Tag.description)
        .join(Tag, Tag.id == ProjectTag.tag_id)
        .where(ProjectTag.project_id.in_(project_ids))
        .order_by(func.lower(Tag.name), Tag.id)
    ).all()
    for project_id, tag_id, name, title, description in rows:
        result[project_id].append(
            {"id": tag_id, "name": name, "title": title, "description": description}
        )
    return result


def _assignment_counts(db: Session, project_ids: list[int]) -> dict[int, int]:
    result = {project_id: 0 for project_id in project_ids}
    if not project_ids:
        return result
    rows = db.execute(
        select(ProjectResource.project_id, func.count(ProjectResource.resource_id))
        .join(Resource, Resource.id == ProjectResource.resource_id)
        .where(
            ProjectResource.project_id.in_(project_ids),
            Resource.resigned.is_(False),
        )
        .group_by(ProjectResource.project_id)
    ).all()
    for project_id, count in rows:
        result[project_id] = int(count)
    return result


def _report_stats(db: Session, project_ids: list[int]) -> dict[int, dict]:
    result = {project_id: {"status_report_count": 0, "latest_report_at": None} for project_id in project_ids}
    if not project_ids:
        return result
    rows = db.execute(
        select(
            ProjectStatusReport.project_id,
            func.count(ProjectStatusReport.id),
            func.max(ProjectStatusReport.created_at),
        )
        .where(ProjectStatusReport.project_id.in_(project_ids))
        .group_by(ProjectStatusReport.project_id)
    ).all()
    for project_id, count, latest in rows:
        result[project_id] = {"status_report_count": int(count), "latest_report_at": latest}
    return result


def _empty_own_report() -> dict:
    return {"own_report_id": None, "own_report_at": None}


def _keep_newer_report(current: dict, report_id: int, created_at) -> None:
    if created_at is None:
        return
    previous_at = current["own_report_at"]
    previous_id = current["own_report_id"] or 0
    if previous_at is None or (created_at, report_id) > (previous_at, previous_id):
        current["own_report_id"] = report_id
        current["own_report_at"] = created_at


def _own_reports(db: Session, rows: list[Project]) -> dict[int, dict]:
    """Latest report that belongs to each row.

    A parent owns the newest whole-project report (sub_project_id is null).
    A sub-activity owns the newest report tagged with its id.
    """
    result = {row.id: _empty_own_report() for row in rows}
    if not rows:
        return result
    root_ids = [row.id for row in rows if row.parent_id is None]
    child_ids = [row.id for row in rows if row.parent_id is not None]
    if root_ids:
        found = db.execute(
            select(
                ProjectStatusReport.project_id,
                ProjectStatusReport.id,
                ProjectStatusReport.created_at,
            ).where(
                ProjectStatusReport.project_id.in_(root_ids),
                ProjectStatusReport.sub_project_id.is_(None),
            )
        ).all()
        for project_id, report_id, created_at in found:
            slot = result.get(project_id)
            if slot is not None:
                _keep_newer_report(slot, report_id, created_at)
    if child_ids:
        found = db.execute(
            select(
                ProjectStatusReport.sub_project_id,
                ProjectStatusReport.id,
                ProjectStatusReport.created_at,
            ).where(ProjectStatusReport.sub_project_id.in_(child_ids))
        ).all()
        for sub_project_id, report_id, created_at in found:
            slot = result.get(sub_project_id)
            if slot is not None:
                _keep_newer_report(slot, report_id, created_at)
    return result


def _contribution_rows(db: Session, project_ids: list[int]) -> dict[int, list[dict]]:
    result = {project_id: [] for project_id in project_ids}
    if not project_ids:
        return result
    rows = list(
        db.scalars(
            select(ProjectContribution)
            .options(
                joinedload(ProjectContribution.resource).joinedload(Resource.department),
                joinedload(ProjectContribution.resource).joinedload(Resource.designation),
                joinedload(ProjectContribution.resource)
                .joinedload(Resource.company_links)
                .joinedload(ResourceCompany.company),
            )
            .where(ProjectContribution.project_id.in_(project_ids))
            .order_by(ProjectContribution.ended_at.desc(), ProjectContribution.id.desc())
        ).unique().all()
    )
    for row in rows:
        result[row.project_id].append(
            {
                "id": row.id,
                **_person_fields(row.resource),
                "started_at": row.started_at,
                "ended_at": row.ended_at,
                "utilization_percent": row.utilization_percent,
                "project_role": row.project_role,
                "highlights": row.highlights,
            }
        )
    return result


def _replace_groups(db: Session, project_id: int, group_ids: list[int]) -> None:
    _require_groups(db, group_ids)
    existing = list(
        db.scalars(select(ProjectGroupMember).where(ProjectGroupMember.project_id == project_id)).all()
    )
    current = {row.group_id for row in existing}
    wanted = set(group_ids)
    for row in existing:
        if row.group_id not in wanted:
            db.delete(row)
    for group_id in group_ids:
        if group_id not in current:
            db.add(ProjectGroupMember(project_id=project_id, group_id=group_id))
    db.flush()


def _sub_project_summaries(db: Session, root_id: int) -> list[dict]:
    rows = db.scalars(
        select(Project)
        .where(Project.parent_id == root_id)
        .order_by(func.lower(Project.name), Project.id)
    ).all()
    return [
        {"id": row.id, "name": row.name, "status": row.status, "description": row.description}
        for row in rows
    ]


def _payload(
    db: Session,
    row: Project,
    groups: list[dict] | None = None,
    tags: list[dict] | None = None,
    stats: dict | None = None,
    contributions: list[dict] | None = None,
) -> dict:
    source = _root_of(db, row)
    assignments = []
    for link in _assignment_rows(db, source.id):
        person = link.resource
        assignments.append(
            {
                **_person_fields(person),
                "project_role": link.project_role,
                "utilization_percent": link.utilization_percent,
                "onboarded": link.onboarded,
                "started_at": link.started_at,
            }
        )
    counts = _resource_project_counts(db, [item["resource_id"] for item in assignments])
    for item in assignments:
        item["project_count"] = counts.get(item["resource_id"], 0)
    if groups is None:
        groups = _group_map(db, [source.id]).get(source.id, [])
    if tags is None:
        tags = _tag_map(db, [source.id]).get(source.id, [])
    if stats is None:
        stats = _report_stats(db, [source.id]).get(source.id, {"status_report_count": 0, "latest_report_at": None})
    if contributions is None:
        contributions = _contribution_rows(db, [source.id]).get(source.id, [])
    own = _own_reports(db, [row]).get(row.id, _empty_own_report())
    active_count = sum(1 for item in assignments if not item["resigned"])
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "status": row.status,
        "archived": source.archived,
        "reports_with_pmo": source.reports_with_pmo,
        "report_cadence_days": source.report_cadence_days,
        "external_url": source.external_url,
        "tags": tags,
        "assignment_count": active_count,
        "resource_count": active_count,
        "status_report_count": stats["status_report_count"],
        "latest_report_at": stats["latest_report_at"],
        "own_report_id": own["own_report_id"],
        "own_report_at": own["own_report_at"],
        "assignments": assignments,
        "contributions": contributions,
        "groups": groups,
        "section_id": source.section_id,
        "section_name": _section_name(db, source.section_id),
        "parent_id": row.parent_id,
        "parent_name": None if row.parent_id is None else source.name,
        "sub_projects": _sub_project_summaries(db, source.id),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _section_name(db: Session, section_id: int | None) -> str | None:
    if section_id is None:
        return None
    return db.scalar(select(ProjectSection.name).where(ProjectSection.id == section_id))


def _section_names(db: Session, rows: list[Project]) -> dict[int, str]:
    ids = {row.section_id for row in rows if row.section_id is not None}
    if not ids:
        return {}
    found = db.execute(
        select(ProjectSection.id, ProjectSection.name).where(ProjectSection.id.in_(ids))
    ).all()
    return {section_id: name for section_id, name in found}


def _list_payload(
    row: Project,
    source: Project,
    groups: list[dict],
    tags: list[dict],
    stats: dict,
    assignment_count: int,
    section_name: str | None = None,
    parent_name: str | None = None,
    sub_activities: list[dict] | None = None,
    own: dict | None = None,
) -> dict:
    report = own or _empty_own_report()
    activities = sub_activities or []
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "status": row.status,
        "archived": source.archived,
        "reports_with_pmo": source.reports_with_pmo,
        "report_cadence_days": source.report_cadence_days,
        "external_url": source.external_url,
        "tags": tags,
        "assignment_count": assignment_count,
        "resource_count": assignment_count,
        "status_report_count": stats["status_report_count"],
        "latest_report_at": stats["latest_report_at"],
        "own_report_id": report["own_report_id"],
        "own_report_at": report["own_report_at"],
        "groups": groups,
        "section_id": source.section_id,
        "section_name": section_name if source.section_id is not None else None,
        "parent_id": row.parent_id,
        "parent_name": parent_name,
        "sub_activity_count": len(activities),
        "sub_activities": activities,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _sub_activities(db: Session, project_ids: list[int]) -> dict[int, list[dict]]:
    if not project_ids:
        return {}
    found = db.execute(
        select(Project.id, Project.parent_id, Project.name)
        .where(Project.parent_id.in_(project_ids))
        .order_by(func.lower(Project.name), Project.id)
    ).all()
    grouped: dict[int, list[dict]] = {}
    for project_id, parent_id, name in found:
        grouped.setdefault(parent_id, []).append({"id": project_id, "name": name})
    return grouped


def _list_payloads(db: Session, rows: list[Project], sub_activities: dict[int, list[dict]] | None = None) -> list[dict]:
    parent_ids = {row.parent_id for row in rows if row.parent_id is not None}
    parents = {}
    if parent_ids:
        parents = {
            parent.id: parent
            for parent in db.scalars(select(Project).where(Project.id.in_(parent_ids))).all()
        }
    sources = [parents.get(row.parent_id, row) if row.parent_id is not None else row for row in rows]
    source_ids = list({source.id for source in sources})
    grouped = _group_map(db, source_ids)
    tagged = _tag_map(db, source_ids)
    stats = _report_stats(db, source_ids)
    own_reports = _own_reports(db, rows)
    counts = _assignment_counts(db, source_ids)
    names = _section_names(db, sources)
    empty_stats = {"status_report_count": 0, "latest_report_at": None}
    payloads = []
    for row, source in zip(rows, sources, strict=True):
        payloads.append(
            _list_payload(
                row,
                source,
                grouped.get(source.id, []),
                tagged.get(source.id, []),
                stats.get(source.id, empty_stats),
                counts.get(source.id, 0),
                names.get(source.section_id) if source.section_id is not None else None,
                None if row.parent_id is None else source.name,
                [] if sub_activities is None else sub_activities.get(row.id, []),
                own_reports.get(row.id, _empty_own_report()),
            )
        )
    return payloads


def _with_family(rows: list[Project], needle: str) -> list[Project]:
    if not needle:
        kept = rows
    else:
        def matches(row: Project) -> bool:
            haystack = f"{row.name}\n{row.description or ''}".lower()
            return needle in haystack

        matched = {row.id for row in rows if matches(row)}
        parent_hits = {row.id for row in rows if row.id in matched and row.parent_id is None}
        keep = set(matched)
        for row in rows:
            if row.id in matched and row.parent_id is not None:
                keep.add(row.parent_id)
            if row.parent_id in parent_hits:
                keep.add(row.id)
        kept = [row for row in rows if row.id in keep]
    children: dict[int, list[Project]] = {}
    for row in kept:
        if row.parent_id is not None:
            children.setdefault(row.parent_id, []).append(row)
    ordered: list[Project] = []
    seen: set[int] = set()
    for row in kept:
        if row.parent_id is not None or row.id in seen:
            continue
        ordered.append(row)
        seen.add(row.id)
        kids = sorted(children.get(row.id, []), key=lambda child: (child.name.lower(), child.id))
        for child in kids:
            if child.id not in seen:
                ordered.append(child)
                seen.add(child.id)
    return ordered


def list_projects(
    db: Session,
    q: str | None = None,
    group_id: int | None = None,
    ungrouped: bool = False,
    archived: bool = False,
    tag_id: int | None = None,
    resource_id: int | None = None,
    view_set_id: int | None = None,
) -> list[dict]:
    if group_id is not None and ungrouped:
        raise AppError(422, "Choose a view or ungrouped projects")
    if group_id is not None and db.get(ProjectGroup, group_id) is None:
        raise AppError(404, "View not found")
    if view_set_id is not None and db.get(ViewSet, view_set_id) is None:
        raise AppError(404, "Group not found")
    if tag_id is not None and db.get(Tag, tag_id) is None:
        raise AppError(404, "Label not found")
    if resource_id is not None and db.get(Resource, resource_id) is None:
        raise AppError(404, "Person not found")
    parent = aliased(Project)
    source_id = case((Project.parent_id.is_not(None), Project.parent_id), else_=Project.id)
    source_archived = case((Project.parent_id.is_not(None), parent.archived), else_=Project.archived)
    stmt = select(Project).outerjoin(parent, parent.id == Project.parent_id)
    if resource_id is None:
        stmt = stmt.where(source_archived.is_(archived))
    else:
        stmt = stmt.where(
            source_id.in_(
                select(ProjectResource.project_id).where(ProjectResource.resource_id == resource_id)
            )
        )
    if group_id is not None:
        stmt = stmt.where(
            source_id.in_(
                select(ProjectGroupMember.project_id).where(ProjectGroupMember.group_id == group_id)
            )
        )
    if view_set_id is not None:
        stmt = stmt.where(
            source_id.in_(
                select(ProjectGroupMember.project_id)
                .join(ProjectGroup, ProjectGroup.id == ProjectGroupMember.group_id)
                .where(ProjectGroup.view_set_id == view_set_id)
            )
        )
    if ungrouped:
        stmt = stmt.where(~source_id.in_(select(ProjectGroupMember.project_id)))
    if tag_id is not None:
        stmt = stmt.where(
            source_id.in_(select(ProjectTag.project_id).where(ProjectTag.tag_id == tag_id))
        )
    needle = (q or "").strip().lower()
    rows = list(db.scalars(stmt.order_by(Project.updated_at.desc(), func.lower(Project.name), Project.id)).unique().all())
    ordered = _with_family(rows, needle)
    if archived and resource_id is None:
        ordered = [row for row in ordered if row.parent_id is None]
    sub_activities = _sub_activities(db, [row.id for row in ordered if row.parent_id is None])
    return _list_payloads(db, ordered, sub_activities)


def get_project(db: Session, project_id: int) -> dict:
    return _payload(db, _require_project(db, project_id))


def create_project(db: Session, body: ProjectWrite) -> dict:
    now = utcnow()
    row = Project(
        name=body.name,
        description=body.description,
        status=body.status.value,
        reports_with_pmo=body.reports_with_pmo,
        report_cadence_days=body.report_cadence_days,
        external_url=body.external_url,
        created_at=now,
        updated_at=now,
    )
    _require_groups(db, body.group_ids)
    db.add(row)
    db.flush()
    _replace_groups(db, row.id, body.group_ids)
    if body.tags:
        set_project_tags(db, row.id, body.tags)
    return _payload(db, row)


def _has_incomplete_subproject(db: Session, project_id: int) -> bool:
    found = db.scalar(
        select(Project.id)
        .where(Project.parent_id == project_id, Project.status != "completed")
        .limit(1)
    )
    return found is not None


def _reject_incomplete_on_completed_project(parent: Project) -> None:
    if parent.status == "completed":
        raise AppError(422, "Reopen the project before leaving a sub-activity incomplete.")


def create_subproject(db: Session, project_id: int, body: SubProjectWrite) -> dict:
    parent = _require_project(db, project_id)
    _reject_archived(db, parent)
    if parent.parent_id is not None:
        raise AppError(422, "A sub-activity cannot contain another sub-activity")
    if parent.status == "completed" and body.status.value != "completed":
        raise AppError(422, "Reopen the project before adding an incomplete sub-activity.")
    now = utcnow()
    row = Project(
        name=body.name,
        description=body.description,
        status=body.status.value,
        parent_id=parent.id,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.flush()
    return _payload(db, row)


def patch_project(db: Session, project_id: int, body: ProjectPatch) -> dict:
    row = _require_project(db, project_id)
    _reject_archived(db, row)
    fields = body.model_fields_set
    if row.parent_id is not None and fields & {"reports_with_pmo", "report_cadence_days", "external_url", "tags"}:
        raise AppError(422, "A sub-activity inherits this from its project")
    if "status" in fields and body.status is not None:
        if row.parent_id is None and body.status.value == "completed" and _has_incomplete_subproject(db, row.id):
            raise AppError(422, "Complete every sub-activity before marking this project completed.")
        if row.parent_id is not None and body.status.value != "completed":
            parent = db.get(Project, row.parent_id)
            if parent is not None:
                _reject_incomplete_on_completed_project(parent)
    if "name" in fields and body.name is not None:
        row.name = body.name
    if "description" in fields:
        row.description = body.description
    if "status" in fields and body.status is not None:
        row.status = body.status.value
    if "reports_with_pmo" in fields and body.reports_with_pmo is not None:
        row.reports_with_pmo = body.reports_with_pmo
    if "report_cadence_days" in fields:
        row.report_cadence_days = body.report_cadence_days
    if "external_url" in fields:
        row.external_url = body.external_url
    if "tags" in fields and body.tags is not None:
        set_project_tags(db, row.id, body.tags)
    row.updated_at = utcnow()
    db.flush()
    return _payload(db, row)


def archive_project(db: Session, project_id: int) -> dict:
    row = _require_project(db, project_id)
    _reject_inherited(row)
    if row.status != "completed":
        raise AppError(422, "Only a completed project can be archived")
    if not row.archived:
        row.archived = True
        row.updated_at = utcnow()
        db.flush()
    return _payload(db, row)


def unarchive_project(db: Session, project_id: int) -> dict:
    row = _require_project(db, project_id)
    _reject_inherited(row)
    if row.archived:
        row.archived = False
        row.updated_at = utcnow()
        db.flush()
    return _payload(db, row)


def set_project_groups(db: Session, project_id: int, group_ids: list[int]) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    _replace_groups(db, project.id, group_ids)
    return _payload(db, project)


def set_project_all_section(db: Session, project_id: int, section_id: int | None) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    if section_id is not None and db.get(ProjectSection, section_id) is None:
        raise AppError(404, "Section not found")
    project.section_id = section_id
    db.flush()
    return _payload(db, project)


def set_project_section(db: Session, project_id: int, group_id: int, section_id: int | None) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    if db.get(ProjectGroup, group_id) is None:
        raise AppError(404, "View not found")
    member = db.get(ProjectGroupMember, (project_id, group_id))
    if member is None:
        raise AppError(404, "That project is not in this view")
    if section_id is not None:
        section = db.get(ProjectGroupSection, section_id)
        if section is None or section.group_id != group_id:
            raise AppError(404, "Section not found")
    member.section_id = section_id
    db.flush()
    return _payload(db, project)


def move_project_group(db: Session, project_id: int, from_group_id: int, to_group_id: int) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    if db.get(ProjectGroup, from_group_id) is None or db.get(ProjectGroup, to_group_id) is None:
        raise AppError(404, "View not found")
    if from_group_id == to_group_id:
        return _payload(db, project)
    source = db.get(ProjectGroupMember, (project_id, from_group_id))
    if source is None:
        raise AppError(404, "That project is not in this view")
    db.delete(source)
    if db.get(ProjectGroupMember, (project_id, to_group_id)) is None:
        db.add(ProjectGroupMember(project_id=project_id, group_id=to_group_id))
    db.flush()
    return _payload(db, project)


def delete_project(db: Session, project_id: int) -> None:
    row = _require_project(db, project_id)
    _reject_archived(db, row)
    db.delete(row)
    db.flush()


def assign_resource(db: Session, project_id: int, body: AssignmentWrite) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    person = _require_resource(db, body.resource_id)
    if person.resigned:
        raise AppError(409, "That person has resigned")
    existing = db.get(ProjectResource, (project_id, body.resource_id))
    if existing is not None:
        raise AppError(409, "That person is already on this project")
    role = body.project_role.value if isinstance(body.project_role, ProjectRole) else body.project_role
    started = as_utc(body.started_at) if body.started_at is not None else utcnow()
    db.add(
        ProjectResource(
            project_id=project_id,
            resource_id=body.resource_id,
            project_role=role,
            utilization_percent=body.utilization_percent,
            onboarded=body.onboarded,
            started_at=started,
        )
    )
    project.updated_at = utcnow()
    db.flush()
    return _payload(db, project)


def update_assignment(db: Session, project_id: int, resource_id: int, body: AssignmentPatch) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    link = db.get(ProjectResource, (project_id, resource_id))
    if link is None:
        raise AppError(404, "That person is not on this project")
    fields = body.model_fields_set
    if "project_role" in fields and body.project_role is not None:
        link.project_role = body.project_role.value
    if "utilization_percent" in fields and body.utilization_percent is not None:
        link.utilization_percent = body.utilization_percent
    if "onboarded" in fields and body.onboarded is not None:
        link.onboarded = body.onboarded
    project.updated_at = utcnow()
    db.flush()
    return _payload(db, project)


def remove_assignment(db: Session, project_id: int, resource_id: int) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    _reject_inherited(project)
    link = db.get(ProjectResource, (project_id, resource_id))
    if link is None:
        raise AppError(404, "That person is not on this project")
    db.delete(link)
    project.updated_at = utcnow()
    db.flush()
    return _payload(db, project)


def move_assignment(db: Session, project_id: int, resource_id: int, body: MoveAssignment) -> dict:
    has_project = body.to_project_id is not None
    has_unassigned = body.unassigned is True
    if has_project == has_unassigned:
        raise AppError(422, "Provide exactly one of to_project_id or unassigned")
    source = _require_project(db, project_id)
    _reject_archived(db, source)
    _reject_inherited(source)
    person = _require_resource(db, resource_id)
    link = db.get(ProjectResource, (project_id, resource_id))
    if link is None:
        raise AppError(404, "That person is not on this project")
    ended = as_utc(body.ended_at) if body.ended_at is not None else utcnow()
    started = as_utc(body.started_at) if body.started_at is not None else as_utc(link.started_at)
    if ended < started:
        raise AppError(422, "End date cannot be before the contribution started")
    kept_role = link.project_role
    kept_utilization = link.utilization_percent
    kept_onboarded = link.onboarded
    destination = None
    if has_project:
        if person.resigned:
            raise AppError(409, "That person has resigned")
        if body.to_project_id == project_id:
            raise AppError(422, "Cannot move a person onto the same project")
        destination = _require_project(db, body.to_project_id)
        _reject_archived(db, destination)
        _reject_inherited(destination)
        if db.get(ProjectResource, (destination.id, resource_id)) is not None:
            raise AppError(409, "That person is already on the destination project")
    contribution = ProjectContribution(
        project_id=project_id,
        resource_id=resource_id,
        started_at=started,
        ended_at=ended,
        utilization_percent=kept_utilization,
        project_role=kept_role,
        highlights=body.highlights,
    )
    db.add(contribution)
    db.delete(link)
    now = utcnow()
    if destination is not None:
        db.add(
            ProjectResource(
                project_id=destination.id,
                resource_id=person.id,
                project_role=kept_role,
                utilization_percent=kept_utilization,
                onboarded=kept_onboarded,
                started_at=ended,
            )
        )
        destination.updated_at = now
    source.updated_at = now
    db.flush()
    return _payload(db, source)


def _require_contribution(db: Session, project_id: int, contribution_id: int):
    project = _require_project(db, project_id)
    _reject_inherited(project)
    contribution = db.get(ProjectContribution, contribution_id)
    if contribution is None or contribution.project_id != project.id:
        raise AppError(404, "Contribution not found")
    _reject_archived(db, project)
    return project, contribution


def patch_contribution(db: Session, project_id: int, contribution_id: int, body: ContributionPatch) -> dict:
    allowed = {"started_at", "ended_at", "utilization_percent", "project_role", "highlights"}
    present = allowed & body.model_fields_set
    valued = present - {"highlights"}
    if not present or any(getattr(body, name) is None for name in valued):
        raise AppError(422, "Provide started_at, ended_at, utilization_percent, project_role, or highlights")
    project, contribution = _require_contribution(db, project_id, contribution_id)
    started = as_utc(body.started_at) if "started_at" in present else as_utc(contribution.started_at)
    ended = as_utc(body.ended_at) if "ended_at" in present else as_utc(contribution.ended_at)
    if ended < started:
        raise AppError(422, "End date cannot be before the contribution started")
    if "started_at" in present:
        contribution.started_at = started
    if "ended_at" in present:
        contribution.ended_at = ended
    if "utilization_percent" in present:
        contribution.utilization_percent = body.utilization_percent
    if "project_role" in present and body.project_role is not None:
        contribution.project_role = body.project_role.value
    if "highlights" in present:
        contribution.highlights = body.highlights
    project.updated_at = utcnow()
    db.flush()
    return _payload(db, project)


def delete_contribution(db: Session, project_id: int, contribution_id: int) -> dict:
    project, contribution = _require_contribution(db, project_id, contribution_id)
    db.delete(contribution)
    project.updated_at = utcnow()
    db.flush()
    return _payload(db, project)


def _image_dict(image: ProjectStatusReportImage) -> dict:
    return {
        "id": image.id,
        "filename": image.filename,
        "content_type": image.content_type,
        "size": image.size,
    }


def _pdf_dict(pdf: ProjectStatusReportPdf) -> dict:
    return {
        "id": pdf.id,
        "filename": pdf.filename,
        "content_type": pdf.content_type,
        "size": pdf.size,
    }


def _report_dict(report: ProjectStatusReport) -> dict:
    sub_name = None if report.sub_project is None else report.sub_project.name
    return {
        "id": report.id,
        "project_id": report.project_id,
        "body": report.body,
        "flag": report.flag,
        "sub_project_id": report.sub_project_id,
        "sub_project_name": sub_name,
        "images": [_image_dict(image) for image in report.images],
        "pdfs": [_pdf_dict(pdf) for pdf in report.pdfs],
        "created_at": report.created_at,
        "updated_at": report.updated_at,
    }


def _report_day(value) -> str:
    return as_utc(value).date().isoformat()


def _clean_sub_project(db: Session, owner: Project, sub_project_id: int | None) -> int | None:
    if sub_project_id is None:
        return None
    child = db.get(Project, sub_project_id)
    if child is None or child.parent_id != owner.id:
        raise AppError(422, "Choose a sub-activity of this project")
    return child.id


def _reject_duplicate_report(
    db: Session,
    project_id: int,
    stamp,
    sub_project_id: int | None,
    ignore_id: int | None = None,
) -> None:
    day = _report_day(stamp)
    rows = db.scalars(
        select(ProjectStatusReport).where(ProjectStatusReport.project_id == project_id)
    ).all()
    for report in rows:
        if ignore_id is not None and report.id == ignore_id:
            continue
        if report.sub_project_id == sub_project_id and _report_day(report.created_at) == day:
            if sub_project_id is None:
                raise AppError(422, "This project already has a report for this day")
            raise AppError(422, "That sub-activity already has a report for this day")


def list_status_reports(db: Session, project_id: int, limit: int | None, offset: int) -> dict:
    owner = _report_owner(db, project_id)
    sub = aliased(Project)
    rows = list(
        db.scalars(
            select(ProjectStatusReport)
            .outerjoin(sub, sub.id == ProjectStatusReport.sub_project_id)
            .where(ProjectStatusReport.project_id == owner.id)
            .options(
                selectinload(ProjectStatusReport.images),
                selectinload(ProjectStatusReport.pdfs),
                joinedload(ProjectStatusReport.sub_project),
            )
            .order_by(
                ProjectStatusReport.created_at.desc(),
                case((ProjectStatusReport.sub_project_id.is_(None), 0), else_=1),
                func.lower(func.coalesce(sub.name, "")),
                ProjectStatusReport.id.desc(),
            )
        ).unique().all()
    )
    page = rows[offset:] if limit is None else rows[offset:offset + limit]
    return {
        "items": [_report_dict(report) for report in page],
        "total": len(rows),
        "latest_report_at": rows[0].created_at if rows else None,
        "latest": _report_dict(rows[0]) if rows else None,
    }


def create_status_report(db: Session, project_id: int, body: StatusReportCreate) -> dict:
    project = _report_owner(db, project_id)
    _reject_archived(db, project)
    now = utcnow()
    stamp = as_utc(body.created_at) if body.created_at is not None else now
    sub_project_id = _clean_sub_project(db, project, body.sub_project_id)
    _reject_duplicate_report(db, project.id, stamp, sub_project_id)
    report = ProjectStatusReport(
        project_id=project.id,
        body=body.body,
        flag=None if body.flag is None else body.flag.value,
        sub_project_id=sub_project_id,
        created_at=stamp,
        updated_at=stamp,
    )
    db.add(report)
    project.updated_at = now
    db.flush()
    db.expire(report, ["sub_project"])
    return _report_dict(report)


def _require_report(db: Session, project_id: int, report_id: int):
    project = _report_owner(db, project_id)
    report = db.get(ProjectStatusReport, report_id)
    if report is None or report.project_id != project.id:
        raise AppError(404, "Status report not found")
    return project, report


def patch_status_report(db: Session, project_id: int, report_id: int, body: StatusReportPatch) -> dict:
    project, report = _require_report(db, project_id, report_id)
    _reject_archived(db, project)
    now = utcnow()
    report.body = body.body
    if "created_at" in body.model_fields_set and body.created_at is not None:
        report.created_at = as_utc(body.created_at)
    if "flag" in body.model_fields_set:
        report.flag = None if body.flag is None else body.flag.value
    if "sub_project_id" in body.model_fields_set:
        report.sub_project_id = _clean_sub_project(db, project, body.sub_project_id)
    _reject_duplicate_report(db, project.id, report.created_at, report.sub_project_id, ignore_id=report.id)
    report.updated_at = now
    project.updated_at = now
    db.flush()
    db.expire(report, ["sub_project"])
    return _report_dict(report)


def delete_status_report(db: Session, project_id: int, report_id: int) -> None:
    project, report = _require_report(db, project_id, report_id)
    _reject_archived(db, project)
    db.delete(report)
    project.updated_at = utcnow()
    db.flush()


def _require_image(db: Session, project_id: int, report_id: int, image_id: int):
    project, report = _require_report(db, project_id, report_id)
    image = db.get(ProjectStatusReportImage, image_id)
    if image is None or image.report_id != report.id:
        raise AppError(404, "Image not found")
    return project, report, image


def add_status_report_image(db: Session, project_id: int, report_id: int, upload) -> dict:
    project, report = _require_report(db, project_id, report_id)
    _reject_archived(db, project)
    data = read_upload(upload)
    content_type = sniff_image(data)
    count = db.scalar(
        select(func.count())
        .select_from(ProjectStatusReportImage)
        .where(ProjectStatusReportImage.report_id == report.id)
    )
    if count is not None and int(count) >= MAX_IMAGES_PER_REPORT:
        raise AppError(422, "A report can have at most 8 images")
    now = utcnow()
    image = ProjectStatusReportImage(
        report_id=report.id,
        filename=clean_filename(getattr(upload, "filename", None)),
        content_type=content_type,
        size=len(data),
        storage_key=f"pending-{uuid4().hex}",
        created_at=now,
    )
    db.add(image)
    db.flush()
    image.storage_key = store_image(project.id, image.id, content_type, data)
    report.updated_at = now
    project.updated_at = now
    db.flush()
    return _image_dict(image)


def read_status_report_image(db: Session, project_id: int, report_id: int, image_id: int) -> dict:
    _project, _report, image = _require_image(db, project_id, report_id, image_id)
    path = path_for_key(image.storage_key)
    if path is None or not path.is_file():
        raise AppError(404, "Image not found")
    return {
        "data": path.read_bytes(),
        "content_type": image.content_type,
        "filename": image.filename,
    }


def delete_status_report_image(db: Session, project_id: int, report_id: int, image_id: int) -> None:
    project, report, image = _require_image(db, project_id, report_id, image_id)
    _reject_archived(db, project)
    db.delete(image)
    now = utcnow()
    report.updated_at = now
    project.updated_at = now
    db.flush()


def _require_pdf(db: Session, project_id: int, report_id: int, pdf_id: int):
    project, report = _require_report(db, project_id, report_id)
    pdf = db.get(ProjectStatusReportPdf, pdf_id)
    if pdf is None or pdf.report_id != report.id:
        raise AppError(404, "PDF not found")
    return project, report, pdf


def add_status_report_pdf(db: Session, project_id: int, report_id: int, upload) -> dict:
    project, report = _require_report(db, project_id, report_id)
    _reject_archived(db, project)
    data = read_pdf_upload(upload)
    content_type = sniff_pdf(data)
    count = db.scalar(
        select(func.count())
        .select_from(ProjectStatusReportPdf)
        .where(ProjectStatusReportPdf.report_id == report.id)
    )
    if count is not None and int(count) >= MAX_PDFS_PER_REPORT:
        raise AppError(422, "A report can have at most 3 PDFs")
    now = utcnow()
    pdf = ProjectStatusReportPdf(
        report_id=report.id,
        filename=clean_pdf_filename(getattr(upload, "filename", None)),
        content_type=content_type,
        size=len(data),
        storage_key=f"pending-{uuid4().hex}",
        created_at=now,
    )
    db.add(pdf)
    db.flush()
    pdf.storage_key = store_pdf(project.id, pdf.id, data)
    report.updated_at = now
    project.updated_at = now
    db.flush()
    return _pdf_dict(pdf)


def read_status_report_pdf(db: Session, project_id: int, report_id: int, pdf_id: int) -> dict:
    _project, _report, pdf = _require_pdf(db, project_id, report_id, pdf_id)
    path = path_for_pdf_key(pdf.storage_key)
    if path is None or not path.is_file():
        raise AppError(404, "PDF not found")
    return {
        "data": path.read_bytes(),
        "content_type": pdf.content_type,
        "filename": pdf.filename,
    }


def delete_status_report_pdf(db: Session, project_id: int, report_id: int, pdf_id: int) -> None:
    project, report, pdf = _require_pdf(db, project_id, report_id, pdf_id)
    _reject_archived(db, project)
    db.delete(pdf)
    now = utcnow()
    report.updated_at = now
    project.updated_at = now
    db.flush()


def _note_dict(note: ProjectNote) -> dict:
    return {
        "id": note.id,
        "project_id": note.project_id,
        "body": note.body,
        "created_at": note.created_at,
        "updated_at": note.updated_at,
    }


def _reject_duplicate_note(
    db: Session,
    project_id: int,
    stamp,
    ignore_id: int | None = None,
) -> None:
    day = _report_day(stamp)
    rows = db.scalars(select(ProjectNote).where(ProjectNote.project_id == project_id)).all()
    for note in rows:
        if ignore_id is not None and note.id == ignore_id:
            continue
        if _report_day(note.created_at) == day:
            raise AppError(422, "This project already has a note for this day")


def list_notes(db: Session, project_id: int, limit: int | None, offset: int) -> dict:
    project = _require_project(db, project_id)
    rows = list(
        db.scalars(
            select(ProjectNote)
            .where(ProjectNote.project_id == project.id)
            .order_by(ProjectNote.created_at.desc(), ProjectNote.id.desc())
        ).all()
    )
    page = rows[offset:] if limit is None else rows[offset:offset + limit]
    return {
        "items": [_note_dict(note) for note in page],
        "total": len(rows),
        "latest_note_at": rows[0].created_at if rows else None,
        "latest": _note_dict(rows[0]) if rows else None,
    }


def create_note(db: Session, project_id: int, body: NoteCreate) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    now = utcnow()
    stamp = as_utc(body.created_at) if body.created_at is not None else now
    _reject_duplicate_note(db, project.id, stamp)
    note = ProjectNote(
        project_id=project.id,
        body=body.body,
        created_at=stamp,
        updated_at=stamp,
    )
    db.add(note)
    project.updated_at = now
    db.flush()
    return _note_dict(note)


def _require_note(db: Session, project_id: int, note_id: int):
    project = _require_project(db, project_id)
    note = db.get(ProjectNote, note_id)
    if note is None or note.project_id != project.id:
        raise AppError(404, "Note not found")
    _reject_archived(db, project)
    return project, note


def patch_note(db: Session, project_id: int, note_id: int, body: NotePatch) -> dict:
    project, note = _require_note(db, project_id, note_id)
    now = utcnow()
    note.body = body.body
    if "created_at" in body.model_fields_set and body.created_at is not None:
        note.created_at = as_utc(body.created_at)
    _reject_duplicate_note(db, project.id, note.created_at, ignore_id=note.id)
    note.updated_at = now
    project.updated_at = now
    db.flush()
    return _note_dict(note)


def delete_note(db: Session, project_id: int, note_id: int) -> None:
    project, note = _require_note(db, project_id, note_id)
    db.delete(note)
    project.updated_at = utcnow()
    db.flush()


def _milestone_overdue(target_date, completed: bool) -> bool:
    return (not completed) and target_date < utcnow().date()


def _milestone_dict(row: ProjectMilestone) -> dict:
    return {
        "id": row.id,
        "project_id": row.project_id,
        "name": row.name,
        "target_date": row.target_date,
        "completed": row.completed,
        "overdue": _milestone_overdue(row.target_date, row.completed),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def list_milestones(db: Session, project_id: int) -> dict:
    project = _require_project(db, project_id)
    rows = list(
        db.scalars(
            select(ProjectMilestone)
            .where(ProjectMilestone.project_id == project.id)
            .order_by(ProjectMilestone.target_date.asc(), ProjectMilestone.id.asc())
        ).all()
    )
    return {"items": [_milestone_dict(row) for row in rows], "total": len(rows)}


def create_milestone(db: Session, project_id: int, body: MilestoneCreate) -> dict:
    project = _require_project(db, project_id)
    _reject_archived(db, project)
    now = utcnow()
    row = ProjectMilestone(
        project_id=project.id,
        name=body.name,
        target_date=body.target_date,
        completed=body.completed,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    project.updated_at = now
    db.flush()
    return _milestone_dict(row)


def _require_milestone(db: Session, project_id: int, milestone_id: int):
    project = _require_project(db, project_id)
    row = db.get(ProjectMilestone, milestone_id)
    if row is None or row.project_id != project.id:
        raise AppError(404, "Milestone not found")
    _reject_archived(db, project)
    return project, row


def patch_milestone(db: Session, project_id: int, milestone_id: int, body: MilestonePatch) -> dict:
    project, row = _require_milestone(db, project_id, milestone_id)
    now = utcnow()
    if "name" in body.model_fields_set:
        row.name = body.name
    if "target_date" in body.model_fields_set:
        row.target_date = body.target_date
    if "completed" in body.model_fields_set:
        row.completed = body.completed
    row.updated_at = now
    project.updated_at = now
    db.flush()
    return _milestone_dict(row)


def delete_milestone(db: Session, project_id: int, milestone_id: int) -> None:
    project, row = _require_milestone(db, project_id, milestone_id)
    db.delete(row)
    project.updated_at = utcnow()
    db.flush()

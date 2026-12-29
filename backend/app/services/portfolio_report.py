"""Portfolio briefings: views nested under company groups."""

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.clock import as_utc, iso, utcnow
from app.models import (
    Department,
    Designation,
    Project,
    ProjectGroup,
    ProjectGroupMember,
    ProjectResource,
    ProjectStatusReport,
    Resource,
    ViewSet,
)
from app.report_html import clean_report_body, strip_leading_summary
from app.roles import LIFECYCLE, ReportFlag

OMITTED_STATUSES = frozenset({"assessment"})
NOT_WITH_PMO = "Status not available. Reporting is not with PMO."
AWAITING_FIRST_REPORT = "Awaiting the first status report."
STATUS_LABELS = dict(LIFECYCLE)
FLAG_LABELS = {
    ReportFlag.risk.value: "Risk",
    ReportFlag.issue.value: "Issue",
    ReportFlag.blocker.value: "Blocker",
    ReportFlag.decision.value: "Decision",
}


def combine_resources(*groups: list[dict]) -> list[dict]:
    totals: dict[int, dict] = {}
    for people in groups:
        for person in people:
            current = totals.get(person["id"])
            if current is None:
                totals[person["id"]] = {
                    "id": person["id"],
                    "name": person["name"],
                    "department_name": person.get("department_name") or "",
                    "designation_name": person.get("designation_name") or "",
                    "utilization_percent": int(person["utilization_percent"]),
                }
            else:
                current["utilization_percent"] += int(person["utilization_percent"])
                if not current["department_name"] and person.get("department_name"):
                    current["department_name"] = person["department_name"]
                if not current["designation_name"] and person.get("designation_name"):
                    current["designation_name"] = person["designation_name"]
    return sorted(totals.values(), key=lambda item: (item["name"].lower(), item["id"]))


def _reportable(project: Project) -> bool:
    return not project.archived and project.status not in OMITTED_STATUSES


def _stale(reported_at: datetime | None, cadence: int | None, now: datetime) -> bool:
    if reported_at is None:
        return False
    days = cadence if isinstance(cadence, int) and cadence > 0 else 7
    return as_utc(now) - as_utc(reported_at) > timedelta(days=days)


def _latest_reports(
    db: Session, as_of: date | None = None
) -> dict[tuple[int, int | None], ProjectStatusReport]:
    latest: dict[tuple[int, int | None], ProjectStatusReport] = {}
    reports = db.scalars(
        select(ProjectStatusReport).options(
            selectinload(ProjectStatusReport.images),
            selectinload(ProjectStatusReport.pdfs),
        )
    ).all()
    for report in reports:
        if as_of is not None and as_utc(report.created_at).date() > as_of:
            continue
        key = (report.project_id, report.sub_project_id)
        current = latest.get(key)
        if current is None or (report.created_at, report.id) > (current.created_at, current.id):
            latest[key] = report
    return latest


def _assignments(db: Session) -> dict[int, list[dict]]:
    rows = db.execute(
        select(
            ProjectResource.project_id,
            Resource.id,
            Resource.name,
            Department.name,
            Designation.name,
            ProjectResource.utilization_percent,
            Resource.resigned,
        )
        .join(Resource, Resource.id == ProjectResource.resource_id)
        .join(Department, Department.id == Resource.department_id)
        .outerjoin(Designation, Designation.id == Resource.designation_id)
    ).all()
    grouped: dict[int, list[dict]] = defaultdict(list)
    for project_id, resource_id, name, department_name, designation_name, utilization, resigned in rows:
        if resigned:
            continue
        grouped[project_id].append(
            {
                "id": resource_id,
                "name": name,
                "department_name": department_name,
                "designation_name": designation_name or "",
                "utilization_percent": int(utilization),
            }
        )
    for people in grouped.values():
        people.sort(key=lambda item: (item["name"].lower(), item["id"]))
    return grouped


def _status_html(body: str | None) -> str:
    if not isinstance(body, str) or not body.strip():
        return ""
    try:
        cleaned = clean_report_body(body)
    except ValueError:
        return ""
    return strip_leading_summary(cleaned)


def _attachment_rows(report: ProjectStatusReport) -> list[dict]:
    rows = [
        {
            "id": image.id,
            "filename": image.filename,
            "kind": "image",
            "report_id": report.id,
            "project_id": report.project_id,
        }
        for image in report.images
    ]
    rows.extend(
        {
            "id": pdf.id,
            "filename": pdf.filename,
            "kind": "pdf",
            "report_id": report.id,
            "project_id": report.project_id,
        }
        for pdf in report.pdfs
    )
    return rows


def _status_fields(
    report: ProjectStatusReport | None,
    *,
    reports_with_pmo: bool,
    cadence: int | None,
    now: datetime,
    hide: bool,
) -> dict:
    if hide:
        return {
            "reports_with_pmo": reports_with_pmo,
            "status_text": None,
            "status_at": None,
            "stale": False,
            "flag": None,
            "flag_label": None,
            "attachments": [],
        }
    if not reports_with_pmo:
        return {
            "reports_with_pmo": False,
            "status_text": NOT_WITH_PMO,
            "status_at": None,
            "stale": False,
            "flag": None,
            "flag_label": None,
            "attachments": [],
        }
    if report is None:
        return {
            "reports_with_pmo": True,
            "status_text": AWAITING_FIRST_REPORT,
            "status_at": None,
            "stale": True,
            "flag": None,
            "flag_label": None,
            "attachments": [],
        }
    text = _status_html(report.body)
    overdue = _stale(report.created_at, cadence, now)
    return {
        "reports_with_pmo": True,
        "status_text": text or None,
        "status_at": iso(report.created_at) if text or overdue else None,
        "stale": overdue,
        "flag": report.flag if text else None,
        "flag_label": FLAG_LABELS.get(report.flag) if text and report.flag else None,
        "attachments": _attachment_rows(report) if text else [],
    }


def _project_payload(
    project: Project,
    *,
    resources: list[dict],
    status: dict,
    sub_projects: list[dict] | None = None,
    views: list[dict] | None = None,
) -> dict:
    payload = {
        "id": project.id,
        "name": project.name,
        "description": project.description,
        "status": project.status,
        "status_label": STATUS_LABELS.get(project.status, project.status),
        "resources": resources,
        "sub_projects": sub_projects or [],
        **status,
    }
    if views is not None:
        payload["views"] = views
    return payload


def portfolio_report(db: Session, now: datetime | None = None, as_of: date | None = None) -> dict:
    moment = now or utcnow()
    if as_of is not None:
        moment = datetime.combine(as_of, as_utc(moment).timetz())
    sets = db.scalars(select(ViewSet).order_by(ViewSet.position, func.lower(ViewSet.name), ViewSet.id)).all()
    views = db.scalars(
        select(ProjectGroup).order_by(ProjectGroup.position, func.lower(ProjectGroup.name), ProjectGroup.id)
    ).all()
    memberships: dict[int, set[int]] = defaultdict(set)
    for project_id, group_id in db.execute(
        select(ProjectGroupMember.project_id, ProjectGroupMember.group_id)
    ).all():
        memberships[project_id].add(group_id)
    projects = db.scalars(select(Project)).all()
    children: dict[int, list[Project]] = defaultdict(list)
    roots: list[Project] = []
    for project in projects:
        if project.parent_id is None:
            roots.append(project)
        else:
            children[project.parent_id].append(project)
    assigned = _assignments(db)
    latest = _latest_reports(db, as_of)

    def project_views(project_id: int) -> list[dict]:
        member_ids = memberships.get(project_id, set())
        return [
            {"id": row.id, "name": row.name, "kind": row.kind, "position": row.position}
            for row in views
            if row.id in member_ids
        ]

    def build_view(view: ProjectGroup) -> dict | None:
        included = [
            root
            for root in roots
            if view.id in memberships.get(root.id, set()) and _reportable(root)
        ]
        included.sort(key=lambda row: (row.name.lower(), row.id))
        if not included:
            return None
        project_rows = []
        for root in included:
            subs = [child for child in children.get(root.id, []) if _reportable(child)]
            subs.sort(key=lambda row: (row.name.lower(), row.id))
            sub_rows = []
            for child in subs:
                sub_rows.append(
                    _project_payload(
                        child,
                        resources=list(assigned.get(child.id, [])),
                        status=_status_fields(
                            latest.get((root.id, child.id)),
                            reports_with_pmo=root.reports_with_pmo,
                            cadence=root.report_cadence_days,
                            now=moment,
                            hide=False,
                        ),
                    )
                )
            parent_people = combine_resources(
                assigned.get(root.id, []),
                *(row["resources"] for row in sub_rows),
            )
            project_rows.append(
                _project_payload(
                    root,
                    resources=parent_people,
                    status=_status_fields(
                        latest.get((root.id, None)),
                        reports_with_pmo=root.reports_with_pmo,
                        cadence=root.report_cadence_days,
                        now=moment,
                        hide=bool(sub_rows) and root.reports_with_pmo,
                    ),
                    sub_projects=sub_rows,
                    views=project_views(root.id),
                )
            )
        engineers = [
            {"id": person["id"], "name": person["name"]}
            for person in combine_resources(*(row["resources"] for row in project_rows))
        ]
        return {
            "id": view.id,
            "name": view.name,
            "kind": view.kind,
            "description": view.description,
            "project_count": len(project_rows),
            "engineers": engineers,
            "projects": project_rows,
        }

    built: dict[int | None, list[dict]] = defaultdict(list)
    for view in views:
        payload = build_view(view)
        if payload is not None:
            built[view.view_set_id].append(payload)
    groups = []
    for row in sets:
        view_rows = built.get(row.id) or []
        if view_rows:
            groups.append({
                "id": row.id,
                "name": row.name,
                "description": row.description,
                "views": view_rows,
            })
    loose = built.get(None) or []
    if loose:
        groups.append({"id": None, "name": "Workstreams", "description": None, "views": loose})
    return {"groups": groups}

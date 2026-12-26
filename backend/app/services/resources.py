from collections import defaultdict
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.clock import utcnow
from app.errors import AppError
from app.locations import LOCATIONS
from app.models import (
    Company,
    Department,
    Designation,
    Project,
    ProjectResource,
    Resource,
    ResourceCompany,
    ResourceTimeOff,
)
from app.roles import PROJECT_ROLES
from app.schemas import ResourcePatch, ResourceWrite, TimeOffPatch, TimeOffWrite

ROLE_LABELS = dict(PROJECT_ROLES)


def _resource_options():
    return (
        joinedload(Resource.department),
        joinedload(Resource.designation),
        joinedload(Resource.company_links).joinedload(ResourceCompany.company),
    )


def _require(db: Session, resource_id: int) -> Resource:
    row = db.scalar(
        select(Resource).options(*_resource_options()).where(Resource.id == resource_id)
    )
    if row is None:
        raise AppError(404, "Person not found")
    return row


def _require_department(db: Session, department_id: int) -> Department:
    row = db.get(Department, department_id)
    if row is None:
        raise AppError(400, "Department not found")
    return row


def _require_designation(db: Session, designation_id: int | None) -> Designation | None:
    if designation_id is None:
        return None
    row = db.get(Designation, designation_id)
    if row is None:
        raise AppError(400, "Job title not found")
    return row


def _replace_companies(
    db: Session,
    row: Resource,
    emails_by_company: dict[int, str | None],
    *,
    preserve_email: bool,
) -> None:
    wanted = list(emails_by_company)
    found: dict[int, Company] = {}
    if wanted:
        companies = db.scalars(select(Company).where(Company.id.in_(wanted))).all()
        found = {company.id: company for company in companies}
        if len(found) != len(wanted):
            raise AppError(400, "Company not found")
    current = {link.company_id: link for link in list(row.company_links)}
    for company_id, link in current.items():
        if company_id not in found:
            row.company_links.remove(link)
        elif not preserve_email:
            link.email = emails_by_company[company_id]
    for company_id in wanted:
        if company_id not in current:
            row.company_links.append(
                ResourceCompany(
                    company=found[company_id],
                    email=None if preserve_email else emails_by_company[company_id],
                )
            )


def _requested_companies(body: ResourceWrite | ResourcePatch) -> tuple[dict[int, str | None], bool] | None:
    fields = body.model_fields_set
    if "companies" in fields:
        emails: dict[int, str | None] = {}
        for item in body.companies or []:
            if item.id not in emails:
                emails[item.id] = None if item.email is None else str(item.email)
        return emails, False
    if "company_ids" in fields:
        return {company_id: None for company_id in (body.company_ids or [])}, True
    return None


def _company_payloads(row: Resource) -> list[dict]:
    links = sorted(
        row.company_links,
        key=lambda link: (link.company.name.lower(), link.company.id),
    )
    return [
        {
            "id": link.company.id,
            "name": link.company.name,
            "description": link.company.description,
            "icon": link.company.icon,
            "email": link.email,
        }
        for link in links
    ]


def _assignment_payloads(db: Session, resource_id: int) -> list[dict]:
    rows = db.execute(
        select(Project.id, Project.name, ProjectResource.project_role)
        .join(ProjectResource, ProjectResource.project_id == Project.id)
        .where(ProjectResource.resource_id == resource_id, Project.archived.is_(False))
        .order_by(func.lower(Project.name), Project.id)
    ).all()
    return [
        {"project_id": project_id, "project_name": name, "project_role": role}
        for project_id, name, role in rows
    ]


def _payload(db: Session, row: Resource) -> dict:
    department = row.department
    designation = row.designation
    return {
        "id": row.id,
        "name": row.name,
        "email": row.email,
        "location": row.location,
        "department": {
            "id": department.id,
            "name": department.name,
            "description": department.description,
        },
        "designation": None
        if designation is None
        else {
            "id": designation.id,
            "name": designation.name,
            "description": designation.description,
        },
        "companies": _company_payloads(row),
        "resigned": row.resigned,
        "assignments": _assignment_payloads(db, row.id),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def list_resources(
    db: Session,
    q: str | None = None,
    department_id: int | None = None,
    location: str | None = None,
    company_id: int | None = None,
    include_resigned: bool = False,
    resigned_only: bool = False,
    project_count: str | None = None,
) -> list[dict]:
    stmt = select(Resource).options(*_resource_options())
    if resigned_only:
        stmt = stmt.where(Resource.resigned.is_(True))
    elif not include_resigned:
        stmt = stmt.where(Resource.resigned.is_(False))
    needle = (q or "").strip().lower()
    if needle:
        company_email_ids = select(ResourceCompany.resource_id).where(
            func.lower(ResourceCompany.email).contains(needle)
        )
        stmt = stmt.where(
            or_(
                func.lower(Resource.name).contains(needle),
                func.lower(Resource.email).contains(needle),
                Resource.id.in_(company_email_ids),
            )
        )
    if department_id is not None:
        stmt = stmt.where(Resource.department_id == department_id)
    if company_id is not None:
        stmt = stmt.where(
            Resource.id.in_(
                select(ResourceCompany.resource_id).where(ResourceCompany.company_id == company_id)
            )
        )
    if location:
        code = location.strip().upper()
        if code not in LOCATIONS:
            raise AppError(422, "Invalid location")
        stmt = stmt.where(Resource.location == code)
    count = (project_count or "").strip().lower()
    if count:
        if count not in {"multiple", "single", "none"}:
            raise AppError(422, "Invalid project count")
        active = (
            select(ProjectResource.resource_id)
            .join(Project, Project.id == ProjectResource.project_id)
            .where(Project.archived.is_(False))
        )
        grouped = active.group_by(ProjectResource.resource_id)
        if count == "multiple":
            stmt = stmt.where(Resource.id.in_(grouped.having(func.count(ProjectResource.project_id) > 1)))
        elif count == "single":
            stmt = stmt.where(Resource.id.in_(grouped.having(func.count(ProjectResource.project_id) == 1)))
        else:
            stmt = stmt.where(~Resource.id.in_(active))
    rows = db.scalars(stmt.order_by(func.lower(Resource.name), Resource.id)).unique().all()
    return [_payload(db, row) for row in rows]


def get_resource(db: Session, resource_id: int) -> dict:
    return _payload(db, _require(db, resource_id))


def create_resource(db: Session, body: ResourceWrite) -> dict:
    _require_department(db, body.department_id)
    _require_designation(db, body.designation_id)
    now = utcnow()
    row = Resource(
        name=body.name,
        department_id=body.department_id,
        email=str(body.email).lower(),
        location=body.location,
        designation_id=body.designation_id,
        resigned=body.resigned,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    requested = _requested_companies(body)
    if requested is not None:
        emails, preserve_email = requested
        _replace_companies(db, row, emails, preserve_email=preserve_email)
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A person with that email already exists") from exc
    db.refresh(row)
    return get_resource(db, row.id)


def patch_resource(db: Session, resource_id: int, body: ResourcePatch) -> dict:
    row = _require(db, resource_id)
    fields = body.model_fields_set
    if "department_id" in fields and body.department_id is not None:
        _require_department(db, body.department_id)
        row.department_id = body.department_id
    if "designation_id" in fields:
        _require_designation(db, body.designation_id)
        row.designation_id = body.designation_id
    if "name" in fields and body.name is not None:
        row.name = body.name
    if "email" in fields and body.email is not None:
        row.email = str(body.email).lower()
    if "location" in fields:
        row.location = body.location
    if "resigned" in fields and body.resigned is not None:
        row.resigned = body.resigned
    requested = _requested_companies(body)
    if requested is not None:
        emails, preserve_email = requested
        _replace_companies(db, row, emails, preserve_email=preserve_email)
    row.updated_at = utcnow()
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A person with that email already exists") from exc
    return get_resource(db, row.id)


def delete_resource(db: Session, resource_id: int) -> None:
    row = _require(db, resource_id)
    db.delete(row)
    db.flush()


def _time_off_dict(row: ResourceTimeOff) -> dict:
    return {
        "id": row.id,
        "resource_id": row.resource_id,
        "start_date": row.start_date,
        "end_date": row.end_date,
        "note": row.note,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _require_time_off(db: Session, resource_id: int, entry_id: int) -> ResourceTimeOff:
    _require(db, resource_id)
    row = db.get(ResourceTimeOff, entry_id)
    if row is None or row.resource_id != resource_id:
        raise AppError(404, "Holiday or leave not found")
    return row


def _reject_overlap(db: Session, resource_id: int, start_date, end_date, exclude_id: int | None = None) -> None:
    stmt = select(ResourceTimeOff.id).where(
        ResourceTimeOff.resource_id == resource_id,
        ResourceTimeOff.start_date <= end_date,
        ResourceTimeOff.end_date >= start_date,
    )
    if exclude_id is not None:
        stmt = stmt.where(ResourceTimeOff.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise AppError(409, "These dates overlap an existing holiday or leave")


def _upcoming_time_off_dict(entry: ResourceTimeOff, person: Resource, department: Department) -> dict:
    return {
        "id": entry.id,
        "resource_id": person.id,
        "name": person.name,
        "department": {
            "id": department.id,
            "name": department.name,
            "description": department.description,
        },
        "start_date": entry.start_date,
        "end_date": entry.end_date,
        "note": entry.note,
    }


def list_upcoming_time_off(db: Session, all: bool = False) -> list[dict]:
    today = utcnow().date()
    filters = [
        Resource.resigned.is_(False),
        ResourceTimeOff.end_date >= today,
    ]
    if not all:
        filters.append(ResourceTimeOff.start_date <= today + timedelta(days=30))
    rows = db.execute(
        select(ResourceTimeOff, Resource, Department)
        .join(Resource, Resource.id == ResourceTimeOff.resource_id)
        .join(Department, Department.id == Resource.department_id)
        .where(*filters)
        .order_by(ResourceTimeOff.start_date, func.lower(Resource.name), ResourceTimeOff.id)
    ).all()
    seen: set[int] = set()
    chosen = []
    for entry, person, department in rows:
        if person.id in seen:
            continue
        seen.add(person.id)
        chosen.append((entry, person, department))
    return [_upcoming_time_off_dict(entry, person, department) for entry, person, department in chosen]


def list_time_off(db: Session, resource_id: int) -> list[dict]:
    _require(db, resource_id)
    rows = list(
        db.scalars(
            select(ResourceTimeOff)
            .where(ResourceTimeOff.resource_id == resource_id)
            .order_by(ResourceTimeOff.start_date.desc(), ResourceTimeOff.id.desc())
        ).all()
    )
    return [_time_off_dict(row) for row in rows]


def create_time_off(db: Session, resource_id: int, body: TimeOffWrite) -> dict:
    person = _require(db, resource_id)
    _reject_overlap(db, person.id, body.start_date, body.end_date)
    now = utcnow()
    row = ResourceTimeOff(
        resource_id=person.id,
        start_date=body.start_date,
        end_date=body.end_date,
        note=body.note,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.flush()
    return _time_off_dict(row)


def patch_time_off(db: Session, resource_id: int, entry_id: int, body: TimeOffPatch) -> dict:
    row = _require_time_off(db, resource_id, entry_id)
    fields = body.model_fields_set
    start_date = body.start_date if "start_date" in fields else row.start_date
    end_date = body.end_date if "end_date" in fields else row.end_date
    if end_date < start_date:
        raise AppError(422, "End date cannot be before the start date")
    _reject_overlap(db, resource_id, start_date, end_date, exclude_id=row.id)
    if "start_date" in fields:
        row.start_date = body.start_date
    if "end_date" in fields:
        row.end_date = body.end_date
    if "note" in fields:
        row.note = body.note
    row.updated_at = utcnow()
    db.flush()
    return _time_off_dict(row)


def delete_time_off(db: Session, resource_id: int, entry_id: int) -> None:
    row = _require_time_off(db, resource_id, entry_id)
    db.delete(row)
    db.flush()


def _report_assignments(row: Resource) -> list[dict]:
    assignments = []
    for link in row.assignments:
        project = link.project
        if project.archived:
            continue
        assignments.append(
            {
                "project_id": project.id,
                "project_name": project.name,
                "project_role": link.project_role,
                "project_role_label": ROLE_LABELS.get(link.project_role, link.project_role),
                "utilization_percent": int(link.utilization_percent),
            }
        )
    assignments.sort(key=lambda item: (item["project_name"].lower(), item["project_id"]))
    return assignments


def _report_person(row: Resource) -> dict:
    designation = row.designation
    assignments = _report_assignments(row)
    return {
        "id": row.id,
        "name": row.name,
        "email": row.email,
        "location": row.location,
        "designation_name": "" if designation is None else designation.name,
        "companies": [
            {"id": company["id"], "name": company["name"]}
            for company in _company_payloads(row)
        ],
        "utilization_percent": sum(item["utilization_percent"] for item in assignments),
        "assignments": assignments,
    }


def resource_report(db: Session, *, resigned: bool = False) -> dict:
    rows = db.scalars(
        select(Resource)
        .options(
            *_resource_options(),
            joinedload(Resource.assignments).joinedload(ProjectResource.project),
        )
        .where(Resource.resigned.is_(resigned))
        .order_by(func.lower(Resource.name), Resource.id)
    ).unique().all()
    grouped: dict[int, list[dict]] = defaultdict(list)
    departments: dict[int, Department] = {}
    for row in rows:
        departments[row.department_id] = row.department
        grouped[row.department_id].append(_report_person(row))
    ordered = sorted(departments.values(), key=lambda item: (item.name.lower(), item.id))
    return {
        "resigned": resigned,
        "departments": [
            {"id": department.id, "name": department.name, "people": grouped[department.id]}
            for department in ordered
            if grouped[department.id]
        ],
    }

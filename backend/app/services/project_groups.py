from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models import ProjectGroup, ProjectGroupMember, ProjectGroupSection
from app.services.view_sets import group_claims_kind, owner_id_for_kind, require_set
from app.schemas import (
    ProjectGroupCreate,
    ProjectGroupPatch,
    ProjectGroupSectionCreate,
    ProjectGroupSectionPatch,
)


def _require(db: Session, group_id: int) -> ProjectGroup:
    row = db.get(ProjectGroup, group_id)
    if row is None:
        raise AppError(404, "View not found")
    return row


def _taken(db: Session, name: str, exclude_id: int | None = None) -> ProjectGroup | None:
    stmt = select(ProjectGroup).where(func.lower(ProjectGroup.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(ProjectGroup.id != exclude_id)
    return db.scalar(stmt)


def _count(db: Session, group_id: int) -> int:
    return db.scalar(
        select(func.count())
        .select_from(ProjectGroupMember)
        .where(ProjectGroupMember.group_id == group_id)
    ) or 0


def _payload(db: Session, row: ProjectGroup) -> dict:
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "kind": row.kind,
        "position": row.position,
        "project_count": _count(db, row.id),
        "view_set_id": row.view_set_id,
    }


def list_groups(db: Session) -> list[dict]:
    rows = db.scalars(
        select(ProjectGroup).order_by(ProjectGroup.position, func.lower(ProjectGroup.name), ProjectGroup.id)
    ).all()
    return [_payload(db, row) for row in rows]


def _place_view(
    db: Session,
    row: ProjectGroup,
    *,
    old_kind: str,
    old_set_id: int | None,
    kind_changed: bool,
    view_set_in_fields: bool,
    requested_set_id: int | None,
) -> None:
    owner = owner_id_for_kind(db, row.kind)
    if owner is not None:
        row.view_set_id = owner
        return
    if view_set_in_fields:
        if requested_set_id is not None:
            require_set(db, requested_set_id)
        row.view_set_id = requested_set_id
        return
    if kind_changed and group_claims_kind(db, old_set_id, old_kind):
        row.view_set_id = None


def create_group(db: Session, body: ProjectGroupCreate) -> dict:
    if _taken(db, body.name) is not None:
        raise AppError(409, "A view with that name already exists")
    last = db.scalar(select(func.max(ProjectGroup.position)))
    owner = owner_id_for_kind(db, body.kind)
    view_set_id = owner
    if view_set_id is None:
        view_set_id = body.view_set_id
        if view_set_id is not None:
            require_set(db, view_set_id)
    row = ProjectGroup(
        name=body.name,
        description=body.description,
        kind=body.kind,
        position=0 if last is None else int(last) + 1,
        view_set_id=view_set_id,
    )
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A view with that name already exists") from exc
    return _payload(db, row)


def patch_group(db: Session, group_id: int, body: ProjectGroupPatch) -> dict:
    row = _require(db, group_id)
    fields = body.model_fields_set
    old_kind = row.kind
    old_set_id = row.view_set_id
    kind_changed = "kind" in fields and body.kind is not None and body.kind != old_kind
    if "name" in fields and body.name is not None:
        if _taken(db, body.name, exclude_id=row.id) is not None:
            raise AppError(409, "A view with that name already exists")
        row.name = body.name
    if "description" in fields:
        row.description = body.description
    if "kind" in fields and body.kind is not None:
        row.kind = body.kind
    _place_view(
        db,
        row,
        old_kind=old_kind,
        old_set_id=old_set_id,
        kind_changed=kind_changed,
        view_set_in_fields="view_set_id" in fields,
        requested_set_id=body.view_set_id,
    )
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A view with that name already exists") from exc
    return _payload(db, row)


def delete_group(db: Session, group_id: int) -> None:
    row = _require(db, group_id)
    db.delete(row)
    db.flush()


def _require_section(db: Session, group_id: int, section_id: int) -> ProjectGroupSection:
    _require(db, group_id)
    row = db.get(ProjectGroupSection, section_id)
    if row is None or row.group_id != group_id:
        raise AppError(404, "Section not found")
    return row


def _section_taken(db: Session, group_id: int, name: str, exclude_id: int | None = None) -> ProjectGroupSection | None:
    stmt = select(ProjectGroupSection).where(
        ProjectGroupSection.group_id == group_id,
        func.lower(ProjectGroupSection.name) == name.lower(),
    )
    if exclude_id is not None:
        stmt = stmt.where(ProjectGroupSection.id != exclude_id)
    return db.scalar(stmt)


def _section_payload(row: ProjectGroupSection) -> dict:
    return {
        "id": row.id,
        "group_id": row.group_id,
        "name": row.name,
        "position": row.position,
    }


def _ordered_sections(db: Session, group_id: int) -> list[ProjectGroupSection]:
    return list(
        db.scalars(
            select(ProjectGroupSection)
            .where(ProjectGroupSection.group_id == group_id)
            .order_by(ProjectGroupSection.position, func.lower(ProjectGroupSection.name), ProjectGroupSection.id)
        ).all()
    )


def list_sections(db: Session, group_id: int) -> list[dict]:
    _require(db, group_id)
    return [_section_payload(row) for row in _ordered_sections(db, group_id)]


def move_section(db: Session, group_id: int, section_id: int, direction: str) -> list[dict]:
    row = _require_section(db, group_id, section_id)
    rows = _ordered_sections(db, group_id)
    index = next(i for i, item in enumerate(rows) if item.id == row.id)
    target = index - 1 if direction == "up" else index + 1
    if 0 <= target < len(rows):
        rows[index], rows[target] = rows[target], rows[index]
    for position, item in enumerate(rows):
        item.position = position
    db.flush()
    return [_section_payload(item) for item in rows]


def create_section(db: Session, group_id: int, body: ProjectGroupSectionCreate) -> dict:
    _require(db, group_id)
    if _section_taken(db, group_id, body.name) is not None:
        raise AppError(409, "A section with that name already exists")
    last = db.scalar(
        select(func.max(ProjectGroupSection.position)).where(ProjectGroupSection.group_id == group_id)
    )
    row = ProjectGroupSection(
        group_id=group_id,
        name=body.name,
        position=0 if last is None else int(last) + 1,
    )
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A section with that name already exists") from exc
    return _section_payload(row)


def patch_section(db: Session, group_id: int, section_id: int, body: ProjectGroupSectionPatch) -> dict:
    row = _require_section(db, group_id, section_id)
    if "name" in body.model_fields_set and body.name is not None:
        if _section_taken(db, group_id, body.name, exclude_id=row.id) is not None:
            raise AppError(409, "A section with that name already exists")
        row.name = body.name
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A section with that name already exists") from exc
    return _section_payload(row)


def delete_section(db: Session, group_id: int, section_id: int) -> None:
    row = _require_section(db, group_id, section_id)
    db.delete(row)
    db.flush()

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.errors import AppError
from app.models import ProjectGroup, ViewSet, ViewSetKind
from app.schemas import ViewSetCreate, ViewSetPatch

KIND_ORDER = ("company", "department", "workstream")
KIND_LABELS = {
    "company": "Company",
    "department": "Department",
    "workstream": "Workstream",
}


def require_set(db: Session, set_id: int) -> ViewSet:
    row = db.get(ViewSet, set_id)
    if row is None:
        raise AppError(404, "Group not found")
    return row


def owner_id_for_kind(db: Session, kind: str) -> int | None:
    return db.scalar(select(ViewSetKind.view_set_id).where(ViewSetKind.kind == kind))


def group_claims_kind(db: Session, view_set_id: int | None, kind: str) -> bool:
    if view_set_id is None:
        return False
    found = db.scalar(
        select(ViewSetKind.view_set_id).where(
            ViewSetKind.view_set_id == view_set_id,
            ViewSetKind.kind == kind,
        )
    )
    return found is not None


def _taken(db: Session, name: str, exclude_id: int | None = None) -> ViewSet | None:
    stmt = select(ViewSet).where(func.lower(ViewSet.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(ViewSet.id != exclude_id)
    return db.scalar(stmt)


def _ordered_kinds(kinds) -> list[str]:
    present = set(kinds)
    return [kind for kind in KIND_ORDER if kind in present]


def _payload(row: ViewSet) -> dict:
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "position": row.position,
        "kinds": _ordered_kinds(claim.kind for claim in row.kind_claims),
    }


def _apply_kinds(db: Session, row: ViewSet, kinds: list[str]) -> None:
    wanted = set(kinds)
    current = {claim.kind for claim in list(row.kind_claims)}
    for kind in wanted - current:
        owner = db.scalar(
            select(ViewSet)
            .join(ViewSetKind, ViewSetKind.view_set_id == ViewSet.id)
            .where(ViewSetKind.kind == kind, ViewSet.id != row.id)
        )
        if owner is not None:
            raise AppError(409, f"{KIND_LABELS[kind]} views are already assigned to {owner.name}")

    row.kind_claims = [claim for claim in row.kind_claims if claim.kind in wanted]
    for kind in _ordered_kinds(wanted - current):
        row.kind_claims.append(ViewSetKind(kind=kind, view_set_id=row.id))
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "That view type is already assigned to a group") from exc

    removed = current - wanted
    added = wanted - current
    if removed:
        db.execute(
            update(ProjectGroup)
            .where(ProjectGroup.view_set_id == row.id, ProjectGroup.kind.in_(removed))
            .values(view_set_id=None)
        )
    if added:
        db.execute(
            update(ProjectGroup).where(ProjectGroup.kind.in_(added)).values(view_set_id=row.id)
        )
    db.expire(row, ["kind_claims"])


def list_sets(db: Session) -> list[dict]:
    rows = db.scalars(
        select(ViewSet)
        .options(selectinload(ViewSet.kind_claims))
        .order_by(ViewSet.position, func.lower(ViewSet.name), ViewSet.id)
    ).all()
    return [_payload(row) for row in rows]


def create_set(db: Session, body: ViewSetCreate) -> dict:
    if _taken(db, body.name) is not None:
        raise AppError(409, "A group with that name already exists")
    last = db.scalar(select(func.max(ViewSet.position)))
    row = ViewSet(
        name=body.name,
        description=body.description,
        position=0 if last is None else int(last) + 1,
    )
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A group with that name already exists") from exc
    if body.kinds:
        _apply_kinds(db, row, list(body.kinds))
    return _payload(row)


def patch_set(db: Session, set_id: int, body: ViewSetPatch) -> dict:
    row = require_set(db, set_id)
    fields = body.model_fields_set
    if "name" in fields and body.name is not None:
        if _taken(db, body.name, exclude_id=row.id) is not None:
            raise AppError(409, "A group with that name already exists")
        row.name = body.name
    if "description" in fields:
        row.description = body.description
    try:
        with db.begin_nested():
            db.flush()
    except IntegrityError as exc:
        raise AppError(409, "A group with that name already exists") from exc
    if "kinds" in fields:
        _apply_kinds(db, row, list(body.kinds or []))
    return _payload(row)


def delete_set(db: Session, set_id: int) -> None:
    row = require_set(db, set_id)
    db.execute(update(ProjectGroup).where(ProjectGroup.view_set_id == set_id).values(view_set_id=None))
    db.delete(row)
    db.flush()

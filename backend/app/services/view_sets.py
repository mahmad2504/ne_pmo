from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models import ProjectGroup, ViewSet
from app.schemas import ViewSetCreate, ViewSetPatch


def require_set(db: Session, set_id: int) -> ViewSet:
    row = db.get(ViewSet, set_id)
    if row is None:
        raise AppError(404, "Group not found")
    return row


def _taken(db: Session, name: str, exclude_id: int | None = None) -> ViewSet | None:
    stmt = select(ViewSet).where(func.lower(ViewSet.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(ViewSet.id != exclude_id)
    return db.scalar(stmt)


def _payload(row: ViewSet) -> dict:
    return {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "position": row.position,
    }


def list_sets(db: Session) -> list[dict]:
    rows = db.scalars(
        select(ViewSet).order_by(ViewSet.position, func.lower(ViewSet.name), ViewSet.id)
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
    return _payload(row)


def delete_set(db: Session, set_id: int) -> None:
    row = require_set(db, set_id)
    db.execute(update(ProjectGroup).where(ProjectGroup.view_set_id == set_id).values(view_set_id=None))
    db.delete(row)
    db.flush()

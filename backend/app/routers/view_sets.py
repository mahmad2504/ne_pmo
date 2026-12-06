from fastapi import APIRouter, Depends, Response
from fastapi.responses import Response as RawResponse
from sqlalchemy.orm import Session

from app.auth import require_admin, require_reader
from app.database import get_db
from app.schemas import ViewSetCreate, ViewSetOut, ViewSetPatch
from app.services import view_sets as service

router = APIRouter(prefix="/api/view-sets", tags=["view-sets"])


@router.get("", response_model=list[ViewSetOut], dependencies=[Depends(require_reader)])
def list_sets(db: Session = Depends(get_db, scope="function")):
    return service.list_sets(db)


@router.post("", status_code=201, response_model=ViewSetOut, dependencies=[Depends(require_admin)])
def create_set(body: ViewSetCreate, response: Response, db: Session = Depends(get_db, scope="function")):
    payload = service.create_set(db, body)
    response.headers["Location"] = f"/api/view-sets/{payload['id']}"
    return payload


@router.patch("/{set_id}", response_model=ViewSetOut, dependencies=[Depends(require_admin)])
def patch_set(set_id: int, body: ViewSetPatch, db: Session = Depends(get_db, scope="function")):
    return service.patch_set(db, set_id, body)


@router.delete("/{set_id}", dependencies=[Depends(require_admin)])
def delete_set(set_id: int, db: Session = Depends(get_db, scope="function")):
    service.delete_set(db, set_id)
    return RawResponse(status_code=204)

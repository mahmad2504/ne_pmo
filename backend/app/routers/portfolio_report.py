from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import require_reader
from app.database import get_db
from app.services.portfolio_report import portfolio_report

router = APIRouter(prefix="/api/portfolio-report", tags=["portfolio-report"])


@router.get("", dependencies=[Depends(require_reader)])
def get_portfolio_report(db: Session = Depends(get_db, scope="function")):
    return portfolio_report(db)

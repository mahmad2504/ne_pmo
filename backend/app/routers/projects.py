from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from fastapi.responses import Response as RawResponse
from sqlalchemy.orm import Session

from app.auth import require_admin, require_reader
from app.database import get_db
from app.schemas import (
    AssignmentPatch,
    AssignmentWrite,
    ContributionPatch,
    MoveAssignment,
    MilestoneCreate,
    MilestoneList,
    MilestoneOut,
    MilestonePatch,
    NoteCreate,
    NoteList,
    NoteOut,
    NotePatch,
    ProjectGroupMove,
    ProjectGroupsWrite,
    ProjectSectionWrite,
    ProjectListItem,
    ProjectOut,
    ProjectPatch,
    ProjectWrite,
    SubProjectWrite,
    StatusReportCreate,
    StatusReportImageOut,
    StatusReportPdfOut,
    StatusReportList,
    StatusReportOut,
    StatusReportPatch,
)
from app.services import projects as service

router = APIRouter(prefix="/api/projects", tags=["projects"])


@router.get("", response_model=list[ProjectListItem], dependencies=[Depends(require_reader)])
def list_projects(
    q: str | None = None,
    group_id: int | None = None,
    ungrouped: bool = False,
    archived: bool = False,
    tag_id: int | None = None,
    resource_id: int | None = None,
    view_set_id: int | None = None,
    db: Session = Depends(get_db, scope="function"),
):
    return service.list_projects(
        db,
        q=q,
        group_id=group_id,
        ungrouped=ungrouped,
        archived=archived,
        tag_id=tag_id,
        resource_id=resource_id,
        view_set_id=view_set_id,
    )


@router.post("", status_code=201, response_model=ProjectOut, dependencies=[Depends(require_admin)])
def create_project(body: ProjectWrite, response: Response, db: Session = Depends(get_db, scope="function")):
    payload = service.create_project(db, body)
    response.headers["Location"] = f"/api/projects/{payload['id']}"
    return payload


@router.post(
    "/{project_id}/sub-projects",
    status_code=201,
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def create_subproject(
    project_id: int,
    body: SubProjectWrite,
    response: Response,
    db: Session = Depends(get_db, scope="function"),
):
    payload = service.create_subproject(db, project_id, body)
    response.headers["Location"] = f"/api/projects/{payload['id']}"
    return payload


@router.get("/{project_id}", response_model=ProjectOut, dependencies=[Depends(require_reader)])
def get_project(project_id: int, db: Session = Depends(get_db, scope="function")):
    return service.get_project(db, project_id)


@router.patch("/{project_id}", response_model=ProjectOut, dependencies=[Depends(require_admin)])
def patch_project(project_id: int, body: ProjectPatch, db: Session = Depends(get_db, scope="function")):
    return service.patch_project(db, project_id, body)


@router.post("/{project_id}/archive", response_model=ProjectOut, dependencies=[Depends(require_admin)])
def archive_project(project_id: int, db: Session = Depends(get_db, scope="function")):
    return service.archive_project(db, project_id)


@router.post("/{project_id}/unarchive", response_model=ProjectOut, dependencies=[Depends(require_admin)])
def unarchive_project(project_id: int, db: Session = Depends(get_db, scope="function")):
    return service.unarchive_project(db, project_id)


@router.delete("/{project_id}", dependencies=[Depends(require_admin)])
def delete_project(project_id: int, db: Session = Depends(get_db, scope="function")):
    service.delete_project(db, project_id)
    return RawResponse(status_code=204)


@router.post(
    "/{project_id}/resources",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def assign_resource(project_id: int, body: AssignmentWrite, db: Session = Depends(get_db, scope="function")):
    return service.assign_resource(db, project_id, body)


@router.patch(
    "/{project_id}/resources/{resource_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def update_assignment(
    project_id: int,
    resource_id: int,
    body: AssignmentPatch,
    db: Session = Depends(get_db, scope="function"),
):
    return service.update_assignment(db, project_id, resource_id, body)


@router.delete(
    "/{project_id}/resources/{resource_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def remove_assignment(project_id: int, resource_id: int, db: Session = Depends(get_db, scope="function")):
    return service.remove_assignment(db, project_id, resource_id)


@router.post(
    "/{project_id}/resources/{resource_id}/move",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def move_assignment(
    project_id: int,
    resource_id: int,
    body: MoveAssignment,
    db: Session = Depends(get_db, scope="function"),
):
    return service.move_assignment(db, project_id, resource_id, body)


@router.patch(
    "/{project_id}/contributions/{contribution_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def patch_contribution(
    project_id: int,
    contribution_id: int,
    body: ContributionPatch,
    db: Session = Depends(get_db, scope="function"),
):
    return service.patch_contribution(db, project_id, contribution_id, body)


@router.delete(
    "/{project_id}/contributions/{contribution_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def delete_contribution(project_id: int, contribution_id: int, db: Session = Depends(get_db, scope="function")):
    return service.delete_contribution(db, project_id, contribution_id)


@router.get(
    "/{project_id}/status-reports",
    response_model=StatusReportList,
    dependencies=[Depends(require_reader)],
)
def list_status_reports(
    project_id: int,
    limit: int | None = Query(default=None, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db, scope="function"),
):
    return service.list_status_reports(db, project_id, limit, offset)


@router.post(
    "/{project_id}/status-reports",
    status_code=201,
    response_model=StatusReportOut,
    dependencies=[Depends(require_admin)],
)
def create_status_report(project_id: int, body: StatusReportCreate, db: Session = Depends(get_db, scope="function")):
    return service.create_status_report(db, project_id, body)


@router.patch(
    "/{project_id}/status-reports/{report_id}",
    response_model=StatusReportOut,
    dependencies=[Depends(require_admin)],
)
def patch_status_report(
    project_id: int,
    report_id: int,
    body: StatusReportPatch,
    db: Session = Depends(get_db, scope="function"),
):
    return service.patch_status_report(db, project_id, report_id, body)


@router.delete(
    "/{project_id}/status-reports/{report_id}",
    dependencies=[Depends(require_admin)],
)
def delete_status_report(project_id: int, report_id: int, db: Session = Depends(get_db, scope="function")):
    service.delete_status_report(db, project_id, report_id)
    return RawResponse(status_code=204)


@router.post(
    "/{project_id}/status-reports/{report_id}/images",
    status_code=201,
    response_model=StatusReportImageOut,
    dependencies=[Depends(require_admin)],
)
def upload_status_report_image(
    project_id: int,
    report_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db, scope="function"),
):
    return service.add_status_report_image(db, project_id, report_id, file)


@router.get(
    "/{project_id}/status-reports/{report_id}/images/{image_id}",
    dependencies=[Depends(require_reader)],
)
def download_status_report_image(
    project_id: int,
    report_id: int,
    image_id: int,
    db: Session = Depends(get_db, scope="function"),
):
    payload = service.read_status_report_image(db, project_id, report_id, image_id)
    filename = payload["filename"].replace('"', "")
    return RawResponse(
        content=payload["data"],
        media_type=payload["content_type"],
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.delete(
    "/{project_id}/status-reports/{report_id}/images/{image_id}",
    dependencies=[Depends(require_admin)],
)
def delete_status_report_image(
    project_id: int,
    report_id: int,
    image_id: int,
    db: Session = Depends(get_db, scope="function"),
):
    service.delete_status_report_image(db, project_id, report_id, image_id)
    return RawResponse(status_code=204)


@router.post(
    "/{project_id}/status-reports/{report_id}/pdfs",
    status_code=201,
    response_model=StatusReportPdfOut,
    dependencies=[Depends(require_admin)],
)
def upload_status_report_pdf(
    project_id: int,
    report_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db, scope="function"),
):
    return service.add_status_report_pdf(db, project_id, report_id, file)


@router.get(
    "/{project_id}/status-reports/{report_id}/pdfs/{pdf_id}",
    dependencies=[Depends(require_reader)],
)
def download_status_report_pdf(
    project_id: int,
    report_id: int,
    pdf_id: int,
    db: Session = Depends(get_db, scope="function"),
):
    payload = service.read_status_report_pdf(db, project_id, report_id, pdf_id)
    filename = payload["filename"].replace('"', "")
    return RawResponse(
        content=payload["data"],
        media_type=payload["content_type"],
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.delete(
    "/{project_id}/status-reports/{report_id}/pdfs/{pdf_id}",
    dependencies=[Depends(require_admin)],
)
def delete_status_report_pdf(
    project_id: int,
    report_id: int,
    pdf_id: int,
    db: Session = Depends(get_db, scope="function"),
):
    service.delete_status_report_pdf(db, project_id, report_id, pdf_id)
    return RawResponse(status_code=204)


@router.get(
    "/{project_id}/notes",
    response_model=NoteList,
    dependencies=[Depends(require_reader)],
)
def list_notes(
    project_id: int,
    limit: int | None = Query(default=None, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db, scope="function"),
):
    return service.list_notes(db, project_id, limit, offset)


@router.post(
    "/{project_id}/notes",
    status_code=201,
    response_model=NoteOut,
    dependencies=[Depends(require_admin)],
)
def create_note(project_id: int, body: NoteCreate, db: Session = Depends(get_db, scope="function")):
    return service.create_note(db, project_id, body)


@router.patch(
    "/{project_id}/notes/{note_id}",
    response_model=NoteOut,
    dependencies=[Depends(require_admin)],
)
def patch_note(
    project_id: int,
    note_id: int,
    body: NotePatch,
    db: Session = Depends(get_db, scope="function"),
):
    return service.patch_note(db, project_id, note_id, body)


@router.delete(
    "/{project_id}/notes/{note_id}",
    dependencies=[Depends(require_admin)],
)
def delete_note(project_id: int, note_id: int, db: Session = Depends(get_db, scope="function")):
    service.delete_note(db, project_id, note_id)
    return RawResponse(status_code=204)


@router.get(
    "/{project_id}/milestones",
    response_model=MilestoneList,
    dependencies=[Depends(require_reader)],
)
def list_milestones(project_id: int, db: Session = Depends(get_db, scope="function")):
    return service.list_milestones(db, project_id)


@router.post(
    "/{project_id}/milestones",
    status_code=201,
    response_model=MilestoneOut,
    dependencies=[Depends(require_admin)],
)
def create_milestone(
    project_id: int, body: MilestoneCreate, db: Session = Depends(get_db, scope="function")
):
    return service.create_milestone(db, project_id, body)


@router.patch(
    "/{project_id}/milestones/{milestone_id}",
    response_model=MilestoneOut,
    dependencies=[Depends(require_admin)],
)
def patch_milestone(
    project_id: int,
    milestone_id: int,
    body: MilestonePatch,
    db: Session = Depends(get_db, scope="function"),
):
    return service.patch_milestone(db, project_id, milestone_id, body)


@router.delete(
    "/{project_id}/milestones/{milestone_id}",
    dependencies=[Depends(require_admin)],
)
def delete_milestone(
    project_id: int, milestone_id: int, db: Session = Depends(get_db, scope="function")
):
    service.delete_milestone(db, project_id, milestone_id)
    return RawResponse(status_code=204)


@router.put(
    "/{project_id}/groups",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def set_groups(project_id: int, body: ProjectGroupsWrite, db: Session = Depends(get_db, scope="function")):
    return service.set_project_groups(db, project_id, body.group_ids)


@router.post(
    "/{project_id}/groups/move",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def move_group(project_id: int, body: ProjectGroupMove, db: Session = Depends(get_db, scope="function")):
    return service.move_project_group(db, project_id, body.from_group_id, body.to_group_id)


@router.patch(
    "/{project_id}/groups/{group_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def set_section(
    project_id: int,
    group_id: int,
    body: ProjectSectionWrite,
    db: Session = Depends(get_db, scope="function"),
):
    return service.set_project_section(db, project_id, group_id, body.section_id)


@router.patch(
    "/{project_id}/section",
    response_model=ProjectOut,
    dependencies=[Depends(require_admin)],
)
def set_all_section(
    project_id: int,
    body: ProjectSectionWrite,
    db: Session = Depends(get_db, scope="function"),
):
    return service.set_project_all_section(db, project_id, body.section_id)

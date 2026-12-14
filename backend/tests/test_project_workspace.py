import base64
from datetime import timedelta

from app.clock import utcnow
from tests.conftest import create_company, create_department, create_person, create_project

_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
_MAX_IMAGE_BYTES = 4 * 1024 * 1024
_MAX_PDF_BYTES = 12 * 1024 * 1024
_PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"


def _label(client, name="Hot", title="Hot item"):
    response = client.post("/api/tags", json={"name": name, "title": title})
    assert response.status_code == 201, response.text
    return response.json()


def test_cadence_labels_and_archive(client):
    label = _label(client, name="rtl", title="RTL")
    project = create_project(client, name="Nimbus")
    assert project["archived"] is False
    assert project["reports_with_pmo"] is False
    assert project["report_cadence_days"] is None
    assert project["resource_count"] == 0
    assert project["tags"] == []

    updated = client.patch(
        f"/api/projects/{project['id']}",
        json={"report_cadence_days": 7, "reports_with_pmo": True, "tags": ["RTL"]},
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["report_cadence_days"] == 7
    assert body["reports_with_pmo"] is True
    assert body["tags"][0]["id"] == label["id"]
    assert body["tags"][0]["name"] == "rtl"

    missing = client.patch(f"/api/projects/{project['id']}", json={"tags": ["nope"]})
    assert missing.status_code == 404

    too_soon = client.post(f"/api/projects/{project['id']}/archive")
    assert too_soon.status_code == 422

    completed = client.patch(f"/api/projects/{project['id']}", json={"status": "completed"})
    assert completed.status_code == 200
    archived = client.post(f"/api/projects/{project['id']}/archive")
    assert archived.status_code == 200, archived.text
    assert archived.json()["archived"] is True

    live = client.get("/api/projects")
    assert project["id"] not in [row["id"] for row in live.json()]
    stored = client.get("/api/projects", params={"archived": True})
    assert [row["name"] for row in stored.json()] == ["Nimbus"]
    by_label = client.get("/api/projects", params={"archived": True, "tag_id": label["id"]})
    assert [row["name"] for row in by_label.json()] == ["Nimbus"]

    reopen = client.patch(f"/api/projects/{project['id']}", json={"status": "in_progress"})
    assert reopen.status_code == 422

    restored = client.post(f"/api/projects/{project['id']}/unarchive")
    assert restored.status_code == 200
    assert restored.json()["archived"] is False
    assert client.get("/api/projects").json()[0]["name"] == "Nimbus"

    cleared = client.patch(f"/api/projects/{project['id']}", json={"report_cadence_days": None, "tags": []})
    assert cleared.status_code == 200
    assert cleared.json()["report_cadence_days"] is None
    assert cleared.json()["tags"] == []


def test_archived_project_cannot_be_edited(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    project = create_project(client, name="Nimbus")
    child = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "Bring-up", "status": "completed"},
    )
    assert child.status_code == 201, child.text
    child_id = child.json()["id"]
    assigned = client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": ada["id"]},
    )
    assert assigned.status_code == 200, assigned.text
    report = client.post(f"/api/projects/{project['id']}/status-reports", json={"body": "Shipped"})
    assert report.status_code == 201, report.text
    note = client.post(f"/api/projects/{project['id']}/notes", json={"body": "Done"})
    assert note.status_code == 201, note.text
    milestone = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Tapeout", "target_date": "2026-06-01"},
    )
    assert milestone.status_code == 201, milestone.text
    view = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream"})
    assert view.status_code == 201, view.text

    completed = client.patch(f"/api/projects/{project['id']}", json={"status": "completed"})
    assert completed.status_code == 200, completed.text
    archived = client.post(f"/api/projects/{project['id']}/archive")
    assert archived.status_code == 200, archived.text

    detail = "Restore the project before editing it."
    blocked = [
        client.patch(f"/api/projects/{project['id']}", json={"name": "Renamed"}),
        client.patch(f"/api/projects/{child_id}", json={"name": "Renamed"}),
        client.post(f"/api/projects/{project['id']}/sub-projects", json={"name": "More", "status": "completed"}),
        client.delete(f"/api/projects/{project['id']}"),
        client.delete(f"/api/projects/{child_id}"),
        client.post(f"/api/projects/{project['id']}/notes", json={"body": "Nope"}),
        client.patch(f"/api/projects/{project['id']}/notes/{note.json()['id']}", json={"body": "Changed"}),
        client.patch(
            f"/api/projects/{project['id']}/status-reports/{report.json()['id']}",
            json={"body": "Changed"},
        ),
        client.post(
            f"/api/projects/{project['id']}/milestones",
            json={"name": "Another", "target_date": "2026-07-01"},
        ),
        client.patch(
            f"/api/projects/{project['id']}/milestones/{milestone.json()['id']}",
            json={"completed": True},
        ),
        client.delete(f"/api/projects/{project['id']}/resources/{ada['id']}"),
        client.put(f"/api/projects/{project['id']}/groups", json={"group_ids": [view.json()["id"]]}),
    ]
    for response in blocked:
        assert response.status_code == 422, response.text
        assert response.json()["detail"] == detail

    stored = client.get(f"/api/projects/{project['id']}")
    assert stored.status_code == 200
    assert stored.json()["name"] == "Nimbus"
    assert stored.json()["archived"] is True
    child_view = client.get(f"/api/projects/{child_id}")
    assert child_view.status_code == 200
    assert child_view.json()["archived"] is True

    restored = client.post(f"/api/projects/{project['id']}/unarchive")
    assert restored.status_code == 200
    renamed = client.patch(f"/api/projects/{project['id']}", json={"name": "Nimbus again"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Nimbus again"


def test_utilization_and_recorded_contribution(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    project = create_project(client, name="Nimbus")
    other = create_project(client, name="Other")

    assigned = client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": ada["id"], "utilization_percent": 40, "onboarded": True, "project_role": "lead"},
    )
    assert assigned.status_code == 200, assigned.text
    row = assigned.json()["assignments"][0]
    assert row["utilization_percent"] == 40
    assert row["onboarded"] is True
    assert row["project_role"] == "lead"
    assert row["started_at"]

    changed = client.patch(
        f"/api/projects/{project['id']}/resources/{ada['id']}",
        json={"utilization_percent": 25},
    )
    assert changed.status_code == 200
    assert changed.json()["assignments"][0]["utilization_percent"] == 25
    assert changed.json()["assignments"][0]["project_role"] == "lead"

    recorded = client.post(
        f"/api/projects/{project['id']}/resources/{ada['id']}/move",
        json={
            "unassigned": True,
            "started_at": "2026-01-01T00:00:00Z",
            "ended_at": "2026-02-01T00:00:00Z",
            "highlights": "  Brought up the block  ",
        },
    )
    assert recorded.status_code == 200, recorded.text
    body = recorded.json()
    assert body["assignments"] == []
    assert body["contributions"][0]["name"] == "Ada"
    assert body["contributions"][0]["utilization_percent"] == 25
    assert body["contributions"][0]["highlights"] == "Brought up the block"
    contribution_id = body["contributions"][0]["id"]

    edited = client.patch(
        f"/api/projects/{project['id']}/contributions/{contribution_id}",
        json={"highlights": "Closed the block", "project_role": "member"},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["contributions"][0]["highlights"] == "Closed the block"
    assert edited.json()["contributions"][0]["project_role"] == "member"

    backwards = client.patch(
        f"/api/projects/{project['id']}/contributions/{contribution_id}",
        json={"ended_at": "2025-01-01T00:00:00Z"},
    )
    assert backwards.status_code == 422

    client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": ada["id"], "utilization_percent": 10},
    )
    moved = client.post(
        f"/api/projects/{project['id']}/resources/{ada['id']}/move",
        json={"to_project_id": other["id"]},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["assignments"] == []
    destination = client.get(f"/api/projects/{other['id']}").json()
    assert destination["assignments"][0]["resource_id"] == ada["id"]
    assert destination["assignments"][0]["utilization_percent"] == 10

    removed = client.delete(f"/api/projects/{project['id']}/contributions/{contribution_id}")
    assert removed.status_code == 200
    assert contribution_id not in [row["id"] for row in removed.json()["contributions"]]


def test_assignment_lists_companies_and_project_count(client):
    department = create_department(client)
    arm = create_company(client, name="ARM")
    ada = create_person(
        client,
        name="Ada",
        email="ada@example.com",
        department_id=department["id"],
        company_ids=[arm["id"]],
    )
    first = create_project(client, name="Nimbus")
    second = create_project(client, name="Other")
    for project in (first, second):
        assigned = client.post(
            f"/api/projects/{project['id']}/resources",
            json={"resource_id": ada["id"]},
        )
        assert assigned.status_code == 200, assigned.text

    for project in (first, second):
        row = client.get(f"/api/projects/{project['id']}").json()["assignments"][0]
        assert row["project_count"] == 2
        assert row["companies"] == [{"name": "ARM", "icon": None, "email": None}]


def test_status_reports(client):
    project = create_project(client, name="Nimbus")
    empty = client.get(f"/api/projects/{project['id']}/status-reports")
    assert empty.status_code == 200
    assert empty.json() == {"items": [], "total": 0, "latest_report_at": None, "latest": None}

    created = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "<p>On track</p><script>alert(1)</script>", "flag": "risk"},
    )
    assert created.status_code == 201, created.text
    report = created.json()
    assert report["body"] == "<p>On track</p>"
    assert report["flag"] == "risk"
    assert "<script>" not in report["body"]

    blank = client.post(f"/api/projects/{project['id']}/status-reports", json={"body": "   "})
    assert blank.status_code == 422

    listed = client.get(f"/api/projects/{project['id']}/status-reports", params={"limit": 1})
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["id"] == report["id"]
    assert listed.json()["latest"]["id"] == report["id"]

    detail = client.get(f"/api/projects/{project['id']}").json()
    assert detail["status_report_count"] == 1
    assert detail["latest_report_at"] == report["created_at"]

    edited = client.patch(
        f"/api/projects/{project['id']}/status-reports/{report['id']}",
        json={"body": "Slipped a day", "flag": None},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["body"] == "Slipped a day"
    assert edited.json()["flag"] is None

    assert client.delete(f"/api/projects/{project['id']}/status-reports/{report['id']}").status_code == 204
    assert client.get(f"/api/projects/{project['id']}").json()["status_report_count"] == 0


def test_status_report_keeps_bullet_lists(client):
    project = create_project(client, name="Nimbus")
    body = "<ul><li>One</li><li>Two</li></ul>"
    created = client.post(f"/api/projects/{project['id']}/status-reports", json={"body": body})
    assert created.status_code == 201, created.text
    assert created.json()["body"] == body
    listed = client.get(f"/api/projects/{project['id']}/status-reports")
    assert listed.json()["items"][0]["body"] == body


def test_status_report_keeps_allowed_font_colors(client):
    project = create_project(client, name="Nimbus")
    body = (
        "<p>"
        '<span style="color:#dc2626">Red</span> '
        '<span style="color: rgb(234, 88, 12)">Orange</span> '
        '<font color="#16a34a">Green</font> '
        '<span style="color:#2563eb;font-size:40px">Blue</span> '
        '<span style="color:#7C3AED">Purple</span> '
        '<span style="color:#111111">Plain</span>'
        '<span style="color:#dc2626;background:url(javascript:alert(1))">Nope</span>'
        "</p>"
    )
    created = client.post(f"/api/projects/{project['id']}/status-reports", json={"body": body})
    assert created.status_code == 201, created.text
    assert created.json()["body"] == (
        "<p>"
        '<span style="color:#dc2626">Red</span> '
        '<span style="color:#ea580c">Orange</span> '
        '<span style="color:#16a34a">Green</span> '
        '<span style="color:#2563eb">Blue</span> '
        '<span style="color:#7c3aed">Purple</span> '
        "PlainNope"
        "</p>"
    )


def test_status_report_patch_keeps_changed_font_color(client):
    project = create_project(client, name="Nimbus")
    created = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "<p>Hello</p>"},
    )
    assert created.status_code == 201, created.text
    report_id = created.json()["id"]

    blocked = client.patch(
        f"/api/projects/{project['id']}/status-reports/{report_id}",
        json={"body": '<p style="color:#dc2626">Hello</p>'},
    )
    assert blocked.status_code == 200, blocked.text
    assert blocked.json()["body"] == '<p><span style="color:#dc2626">Hello</span></p>'

    plain = client.patch(
        f"/api/projects/{project['id']}/status-reports/{report_id}",
        json={"body": '<p style="color:#111111">Hello</p>'},
    )
    assert plain.status_code == 200, plain.text
    assert plain.json()["body"] == "<p>Hello</p>"

    changed = client.patch(
        f"/api/projects/{project['id']}/status-reports/{report_id}",
        json={"body": '<p><span style="color:#2563eb">Hello</span></p>'},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["body"] == '<p><span style="color:#2563eb">Hello</span></p>'

    bold = client.patch(
        f"/api/projects/{project['id']}/status-reports/{report_id}",
        json={"body": '<p><strong style="color:#16a34a">Hello</strong></p>'},
    )
    assert bold.status_code == 200, bold.text
    assert bold.json()["body"] == '<p><strong><span style="color:#16a34a">Hello</span></strong></p>'

    listed = client.get(f"/api/projects/{project['id']}/status-reports")
    assert listed.json()["items"][0]["body"] == '<p><strong><span style="color:#16a34a">Hello</span></strong></p>'


def test_labels_are_a_catalog(client):
    first = _label(client, name="dv", title="Design verification")
    duplicate = client.post("/api/tags", json={"name": "DV", "title": "Again"})
    assert duplicate.status_code == 409
    renamed = client.patch(f"/api/tags/{first['id']}", json={"title": "DV work"})
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "DV work"

    project = create_project(client, name="Chip", tags=["dv"])
    assert project["tags"][0]["name"] == "dv"
    listed = client.get("/api/tags")
    assert listed.json()[0]["project_count"] == 1

    client.set_roles(["user"])
    assert client.get("/api/tags").status_code == 200
    assert client.post("/api/tags", json={"name": "x", "title": "X"}).status_code == 403
    assert client.post(f"/api/projects/{project['id']}/archive").status_code == 403

    client.set_roles(["admin", "user"])
    assert client.delete(f"/api/tags/{first['id']}").status_code == 204
    assert client.get(f"/api/projects/{project['id']}").json()["tags"] == []


def test_external_link(client):
    project = create_project(client, name="Nimbus", external_url="https://example.com/docs")
    assert project["external_url"] == "https://example.com/docs"
    listed = client.get("/api/projects")
    assert listed.status_code == 200
    assert listed.json()[0]["external_url"] == "https://example.com/docs"
    fetched = client.get(f"/api/projects/{project['id']}")
    assert fetched.json()["external_url"] == "https://example.com/docs"

    bare = client.patch(f"/api/projects/{project['id']}", json={"external_url": "example.com/board"})
    assert bare.status_code == 200, bare.text
    assert bare.json()["external_url"] == "https://example.com/board"

    cleared = client.patch(f"/api/projects/{project['id']}", json={"external_url": ""})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["external_url"] is None
    again = client.patch(f"/api/projects/{project['id']}", json={"external_url": "https://example.com/docs"})
    assert again.status_code == 200
    nulled = client.patch(f"/api/projects/{project['id']}", json={"external_url": None})
    assert nulled.status_code == 200
    assert nulled.json()["external_url"] is None

    rejected = client.patch(f"/api/projects/{project['id']}", json={"external_url": "javascript:alert(1)"})
    assert rejected.status_code == 422


def _report(client, project_id):
    created = client.post(f"/api/projects/{project_id}/status-reports", json={"body": "Board photo"})
    assert created.status_code == 201, created.text
    assert created.json()["images"] == []
    assert created.json()["pdfs"] == []
    return created.json()


def _upload(client, project_id, report_id, name="board.png", content=_PNG):
    return client.post(
        f"/api/projects/{project_id}/status-reports/{report_id}/images",
        files={"file": (name, content, "image/png")},
    )


def test_status_report_images(client, tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_IMAGES_DIR", str(tmp_path))
    project = create_project(client, name="Nimbus")
    report = _report(client, project["id"])
    uploaded = _upload(client, project["id"], report["id"])
    assert uploaded.status_code == 201, uploaded.text
    image = uploaded.json()
    assert image["filename"] == "board.png"
    assert image["content_type"] == "image/png"
    assert image["size"] == len(_PNG)
    assert "storage_key" not in image

    folder = tmp_path / str(project["id"])
    stored = list(folder.iterdir())
    assert len(stored) == 1
    assert stored[0].suffix == ".png"
    assert stored[0].read_bytes() == _PNG
    assert stored[0].parent == folder

    fetched = client.get(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/images/{image['id']}"
    )
    assert fetched.status_code == 200
    assert fetched.content == _PNG
    assert fetched.headers["content-type"].startswith("image/png")

    listed = client.get(f"/api/projects/{project['id']}/status-reports")
    assert listed.json()["items"][0]["images"] == [image]

    rejected = _upload(client, project["id"], report["id"], name="notes.txt", content=b"hello")
    assert rejected.status_code == 422
    assert list(folder.iterdir()) == stored

    oversized = _upload(client, project["id"], report["id"], name="big.png", content=b"x" * (_MAX_IMAGE_BYTES + 1))
    assert oversized.status_code == 422
    assert "4 MB" in oversized.json()["detail"]
    assert list(folder.iterdir()) == stored

    for _ in range(7):
        extra = _upload(client, project["id"], report["id"], name="more.png")
        assert extra.status_code == 201, extra.text
    ninth = _upload(client, project["id"], report["id"], name="ninth.png")
    assert ninth.status_code == 422
    assert "8" in ninth.json()["detail"]
    assert len(list(folder.iterdir())) == 8

    client.set_roles(["user"])
    assert client.get(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/images/{image['id']}"
    ).content == _PNG
    assert _upload(client, project["id"], report["id"]).status_code == 403
    client.set_roles(["admin", "user"])

    removed = stored[0]
    assert client.delete(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/images/{image['id']}"
    ).status_code == 204
    assert not removed.exists()
    assert folder.exists()

    assert client.delete(f"/api/projects/{project['id']}/status-reports/{report['id']}").status_code == 204
    assert not folder.exists()


def _upload_pdf(client, project_id, report_id, name="board.pdf", content=_PDF, content_type="application/pdf"):
    return client.post(
        f"/api/projects/{project_id}/status-reports/{report_id}/pdfs",
        files={"file": (name, content, content_type)},
    )


def test_status_report_pdfs(client, tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_PDFS_DIR", str(tmp_path))
    project = create_project(client, name="Nimbus")
    report = _report(client, project["id"])
    uploaded = _upload_pdf(client, project["id"], report["id"], content_type="text/plain")
    assert uploaded.status_code == 201, uploaded.text
    pdf = uploaded.json()
    assert pdf["filename"] == "board.pdf"
    assert pdf["content_type"] == "application/pdf"
    assert pdf["size"] == len(_PDF)
    assert "storage_key" not in pdf

    folder = tmp_path / str(project["id"])
    stored = list(folder.iterdir())
    assert len(stored) == 1
    assert stored[0].suffix == ".pdf"
    assert stored[0].read_bytes() == _PDF

    fetched = client.get(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/pdfs/{pdf['id']}"
    )
    assert fetched.status_code == 200
    assert fetched.content == _PDF
    assert fetched.headers["content-type"].startswith("application/pdf")
    assert "inline" in fetched.headers["content-disposition"]

    listed = client.get(f"/api/projects/{project['id']}/status-reports")
    assert listed.json()["items"][0]["pdfs"] == [pdf]

    rejected = _upload_pdf(client, project["id"], report["id"], name="notes.pdf", content=b"hello")
    assert rejected.status_code == 422
    assert list(folder.iterdir()) == stored

    oversized = _upload_pdf(
        client,
        project["id"],
        report["id"],
        name="big.pdf",
        content=b"%PDF-" + (b"x" * _MAX_PDF_BYTES),
    )
    assert oversized.status_code == 422
    assert "12 MB" in oversized.json()["detail"]
    assert list(folder.iterdir()) == stored

    for _ in range(2):
        extra = _upload_pdf(client, project["id"], report["id"], name="more.pdf")
        assert extra.status_code == 201, extra.text
    fourth = _upload_pdf(client, project["id"], report["id"], name="fourth.pdf")
    assert fourth.status_code == 422
    assert "3" in fourth.json()["detail"]
    assert len(list(folder.iterdir())) == 3

    client.set_roles(["user"])
    assert client.get(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/pdfs/{pdf['id']}"
    ).content == _PDF
    assert _upload_pdf(client, project["id"], report["id"]).status_code == 403
    client.set_roles(["admin", "user"])

    removed = stored[0]
    assert client.delete(
        f"/api/projects/{project['id']}/status-reports/{report['id']}/pdfs/{pdf['id']}"
    ).status_code == 204
    assert not removed.exists()
    assert folder.exists()

    assert client.delete(f"/api/projects/{project['id']}/status-reports/{report['id']}").status_code == 204
    assert not folder.exists()


def test_deleting_project_removes_report_pdfs(client, tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_PDFS_DIR", str(tmp_path))
    project = create_project(client, name="Nimbus")
    report = _report(client, project["id"])
    uploaded = _upload_pdf(client, project["id"], report["id"])
    assert uploaded.status_code == 201, uploaded.text
    folder = tmp_path / str(project["id"])
    assert folder.is_dir()
    assert client.delete(f"/api/projects/{project['id']}").status_code == 204
    assert not folder.exists()


def test_sub_activities_inherit_project_and_share_reports(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    label = client.post("/api/tags", json={"name": "rtl", "title": "RTL"})
    assert label.status_code == 201, label.text
    group = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream"})
    assert group.status_code == 201, group.text
    project = create_project(client, name="Nimbus", description="Parent chip", group_ids=[group.json()["id"]])
    patched = client.patch(
        f"/api/projects/{project['id']}",
        json={
            "reports_with_pmo": True,
            "report_cadence_days": 7,
            "external_url": "https://example.com/nimbus",
            "tags": ["rtl"],
        },
    )
    assert patched.status_code == 200, patched.text
    assigned = client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": ada["id"], "project_role": "lead"},
    )
    assert assigned.status_code == 200, assigned.text

    created = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "Bring-up", "description": "Board bring-up", "status": "in_progress"},
    )
    assert created.status_code == 201, created.text
    child = created.json()
    assert child["parent_id"] == project["id"]
    assert child["parent_name"] == "Nimbus"
    assert child["status"] == "in_progress"
    assert child["reports_with_pmo"] is True
    assert child["report_cadence_days"] == 7
    assert child["external_url"] == "https://example.com/nimbus"
    assert child["tags"][0]["id"] == label.json()["id"]
    assert [row["name"] for row in child["groups"]] == ["Chips"]
    assert [row["resource_id"] for row in child["assignments"]] == [ada["id"]]
    assert child["assignments"][0]["project_count"] == 1
    assert [row["name"] for row in child["sub_projects"]] == ["Bring-up"]
    assert child["sub_projects"][0]["description"] == "Board bring-up"

    assert client.post(f"/api/projects/{child['id']}/sub-projects", json={"name": "Too deep"}).status_code == 422
    assert client.post(
        f"/api/projects/{child['id']}/resources",
        json={"resource_id": ada["id"]},
    ).status_code == 422
    assert client.patch(f"/api/projects/{child['id']}", json={"tags": []}).status_code == 422
    assert client.post(f"/api/projects/{child['id']}/archive").status_code == 422

    renamed = client.patch(f"/api/projects/{child['id']}", json={"name": "Bring-up lab", "status": "closing"})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Bring-up lab"
    assert renamed.json()["status"] == "closing"
    assert renamed.json()["tags"][0]["name"] == "rtl"

    other = create_project(client, name="Other")
    other_child = client.post(f"/api/projects/{other['id']}/sub-projects", json={"name": "DV"})
    assert other_child.status_code == 201, other_child.text

    day = "2026-12-09T00:00:00Z"
    whole = client.post(
        f"/api/projects/{child['id']}/status-reports",
        json={"body": "Project day", "created_at": day},
    )
    assert whole.status_code == 201, whole.text
    assert whole.json()["project_id"] == project["id"]
    assert whole.json()["sub_project_id"] is None

    activity = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "Bring-up day", "created_at": day, "sub_project_id": child["id"]},
    )
    assert activity.status_code == 201, activity.text
    assert activity.json()["sub_project_name"] == "Bring-up lab"

    duplicate = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "Again", "created_at": day, "sub_project_id": child["id"]},
    )
    assert duplicate.status_code == 422
    assert client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "Nope", "created_at": "2026-12-10T00:00:00Z", "sub_project_id": other_child.json()["id"]},
    ).status_code == 422

    listed = client.get(f"/api/projects/{child['id']}/status-reports").json()
    assert [item["sub_project_name"] for item in listed["items"]] == [None, "Bring-up lab"]
    parent = client.get(f"/api/projects/{project['id']}").json()
    child_row = client.get(f"/api/projects/{child['id']}").json()
    assert parent["status_report_count"] == child_row["status_report_count"] == 2
    assert parent["latest_report_at"] == child_row["latest_report_at"] == whole.json()["created_at"]
    assert parent["own_report_id"] == whole.json()["id"]
    assert parent["own_report_at"] == whole.json()["created_at"]
    assert child_row["own_report_id"] == activity.json()["id"]
    assert child_row["own_report_at"] == activity.json()["created_at"]
    assert parent["assignments"][0]["project_count"] == 1

    grouped_rows = client.get("/api/projects", params={"group_id": group.json()["id"]}).json()
    assert [row["name"] for row in grouped_rows] == [
        "Nimbus",
        "Bring-up lab",
    ]
    nimbus = next(row for row in grouped_rows if row["name"] == "Nimbus")
    bringup = next(row for row in grouped_rows if row["name"] == "Bring-up lab")
    assert nimbus["sub_activity_count"] == 1
    assert nimbus["sub_activities"] == [{"id": child["id"], "name": "Bring-up lab"}]
    assert nimbus["own_report_id"] == whole.json()["id"]
    assert nimbus["own_report_at"] == whole.json()["created_at"]
    assert bringup["own_report_id"] == activity.json()["id"]
    assert bringup["own_report_at"] == activity.json()["created_at"]
    searched = client.get("/api/projects", params={"q": "board"}).json()
    assert [row["name"] for row in searched] == [
        "Nimbus",
        "Bring-up lab",
    ]
    nimbus_search = next(row for row in searched if row["name"] == "Nimbus")
    assert nimbus_search["sub_activity_count"] == 1
    assert nimbus_search["sub_activities"] == [{"id": child["id"], "name": "Bring-up lab"}]

    later = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "Later project day", "created_at": "2026-12-11T00:00:00Z"},
    )
    assert later.status_code == 201, later.text
    refreshed = client.get(f"/api/projects/{project['id']}").json()
    still_child = client.get(f"/api/projects/{child['id']}").json()
    assert refreshed["own_report_id"] == later.json()["id"]
    assert refreshed["own_report_at"] == later.json()["created_at"]
    assert refreshed["latest_report_at"] == later.json()["created_at"]
    assert still_child["own_report_id"] == activity.json()["id"]
    assert still_child["own_report_at"] == activity.json()["created_at"]
    assert still_child["latest_report_at"] == later.json()["created_at"]

    assert client.delete(f"/api/projects/{child['id']}").status_code == 204
    remaining = client.get(f"/api/projects/{project['id']}/status-reports").json()["items"]
    referenced = next(item for item in remaining if item["body"] == "Bring-up day")
    assert referenced["sub_project_id"] is None
    assert len(remaining) == 3

    again = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "DV pass", "status": "completed"},
    )
    assert again.status_code == 201, again.text
    assert client.patch(f"/api/projects/{project['id']}", json={"status": "completed"}).status_code == 200
    archived = client.post(f"/api/projects/{project['id']}/archive")
    assert archived.status_code == 200, archived.text
    live_ids = [row["id"] for row in client.get("/api/projects").json()]
    assert project["id"] not in live_ids
    assert again.json()["id"] not in live_ids
    archived_rows = client.get("/api/projects", params={"archived": True}).json()
    assert [row["name"] for row in archived_rows] == ["Nimbus"]
    assert archived_rows[0]["sub_activity_count"] == 1
    found = client.get("/api/projects", params={"archived": True, "q": "DV"}).json()
    assert [row["name"] for row in found] == ["Nimbus"]
    assert found[0]["sub_activity_count"] == 1

    blocked = client.delete(f"/api/projects/{project['id']}")
    assert blocked.status_code == 422
    assert blocked.json()["detail"] == "Restore the project before editing it."
    assert client.get(f"/api/projects/{project['id']}").status_code == 200
    assert client.post(f"/api/projects/{project['id']}/unarchive").status_code == 200
    assert client.delete(f"/api/projects/{project['id']}").status_code == 204
    assert client.get(f"/api/projects/{again.json()['id']}").status_code == 404


def test_project_stays_open_until_sub_activities_are_completed(client):
    project = create_project(client, name="Nimbus")
    created = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "Bring-up", "status": "in_progress"},
    )
    assert created.status_code == 201, created.text
    child = created.json()

    blocked = client.patch(f"/api/projects/{project['id']}", json={"status": "completed"})
    assert blocked.status_code == 422
    assert blocked.json()["detail"] == "Complete every sub-activity before marking this project completed."

    finished = client.patch(f"/api/projects/{child['id']}", json={"status": "completed"})
    assert finished.status_code == 200, finished.text
    completed = client.patch(f"/api/projects/{project['id']}", json={"status": "completed"})
    assert completed.status_code == 200, completed.text
    assert completed.json()["status"] == "completed"

    reopened = client.patch(f"/api/projects/{child['id']}", json={"status": "closing"})
    assert reopened.status_code == 422
    assert reopened.json()["detail"] == "Reopen the project before leaving a sub-activity incomplete."

    added = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "DV", "status": "assessment"},
    )
    assert added.status_code == 422
    assert added.json()["detail"] == "Reopen the project before adding an incomplete sub-activity."

    allowed = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "DV", "status": "completed"},
    )
    assert allowed.status_code == 201, allowed.text
    parent = client.get(f"/api/projects/{project['id']}").json()
    assert parent["status"] == "completed"
    assert [row["status"] for row in parent["sub_projects"]] == ["completed", "completed"]


def test_deleting_project_removes_report_images(client, tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_IMAGES_DIR", str(tmp_path))
    project = create_project(client, name="Nimbus")
    report = _report(client, project["id"])
    uploaded = _upload(client, project["id"], report["id"])
    assert uploaded.status_code == 201, uploaded.text
    folder = tmp_path / str(project["id"])
    assert folder.is_dir()
    assert client.delete(f"/api/projects/{project['id']}").status_code == 204
    assert not folder.exists()


def test_project_notes(client):
    project = create_project(client, name="Nimbus")
    empty = client.get(f"/api/projects/{project['id']}/notes")
    assert empty.status_code == 200
    assert empty.json() == {"items": [], "total": 0, "latest_note_at": None, "latest": None}

    created = client.post(
        f"/api/projects/{project['id']}/notes",
        json={
            "body": "<p>Kickoff</p><ul><li>One</li></ul><script>alert(1)</script>",
            "created_at": "2026-12-01T00:00:00Z",
        },
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["project_id"] == project["id"]
    assert note["body"] == "<p>Kickoff</p><ul><li>One</li></ul>"
    assert "<script>" not in note["body"]

    blank = client.post(f"/api/projects/{project['id']}/notes", json={"body": "   "})
    assert blank.status_code == 422

    same_day = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"body": "Again", "created_at": "2026-12-01T15:00:00Z"},
    )
    assert same_day.status_code == 422
    assert same_day.json()["detail"] == "This project already has a note for this day"

    later = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"body": "Next day", "created_at": "2026-12-02T00:00:00Z"},
    )
    assert later.status_code == 201, later.text

    listed = client.get(f"/api/projects/{project['id']}/notes", params={"limit": 1})
    assert listed.json()["total"] == 2
    assert listed.json()["items"][0]["id"] == later.json()["id"]
    assert listed.json()["latest"]["id"] == later.json()["id"]

    detail = client.get(f"/api/projects/{project['id']}").json()
    assert detail["status_report_count"] == 0
    assert detail["latest_report_at"] is None

    clash = client.patch(
        f"/api/projects/{project['id']}/notes/{later.json()['id']}",
        json={"body": "Moved", "created_at": "2026-12-01T00:00:00Z"},
    )
    assert clash.status_code == 422
    assert clash.json()["detail"] == "This project already has a note for this day"

    edited = client.patch(
        f"/api/projects/{project['id']}/notes/{note['id']}",
        json={"body": "Revised kickoff", "created_at": "2026-12-01T00:00:00Z"},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["body"] == "Revised kickoff"

    report = client.post(
        f"/api/projects/{project['id']}/status-reports",
        json={"body": "Status", "created_at": "2026-12-01T00:00:00Z"},
    )
    assert report.status_code == 201, report.text
    detail = client.get(f"/api/projects/{project['id']}").json()
    assert detail["status_report_count"] == 1
    assert detail["latest_report_at"] == report.json()["created_at"]

    assert client.delete(f"/api/projects/{project['id']}/notes/{note['id']}").status_code == 204
    assert client.get(f"/api/projects/{project['id']}").json()["status_report_count"] == 1
    freed = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"body": "Replacement", "created_at": "2026-12-01T00:00:00Z"},
    )
    assert freed.status_code == 201, freed.text
    missing = client.patch(
        f"/api/projects/{project['id']}/notes/{note['id']}",
        json={"body": "Gone"},
    )
    assert missing.status_code == 404


def test_notes_stay_on_the_project_they_were_written_on(client):
    project = create_project(client, name="Nimbus")
    created = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "Bring-up", "status": "in_progress"},
    )
    assert created.status_code == 201, created.text
    child = created.json()
    day = "2026-12-09T00:00:00Z"

    parent_note = client.post(
        f"/api/projects/{project['id']}/notes",
        json={"body": "Parent note", "created_at": day},
    )
    assert parent_note.status_code == 201, parent_note.text
    assert parent_note.json()["project_id"] == project["id"]

    child_note = client.post(
        f"/api/projects/{child['id']}/notes",
        json={"body": "Child note", "created_at": day},
    )
    assert child_note.status_code == 201, child_note.text
    assert child_note.json()["project_id"] == child["id"]

    parent_items = client.get(f"/api/projects/{project['id']}/notes").json()["items"]
    child_items = client.get(f"/api/projects/{child['id']}/notes").json()["items"]
    assert [item["body"] for item in parent_items] == ["Parent note"]
    assert [item["body"] for item in child_items] == ["Child note"]

    detail = client.get(f"/api/projects/{project['id']}").json()
    assert detail["status_report_count"] == 0
    assert detail["latest_report_at"] is None


def test_project_milestones(client):
    project = create_project(client, name="Nimbus")
    other = create_project(client, name="Other")
    today = utcnow().date()
    past = (today - timedelta(days=3)).isoformat()
    future = (today + timedelta(days=10)).isoformat()

    empty = client.get(f"/api/projects/{project['id']}/milestones")
    assert empty.status_code == 200
    assert empty.json() == {"items": [], "total": 0}

    missing = client.get("/api/projects/999999/milestones")
    assert missing.status_code == 404

    launch = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "  Launch  ", "target_date": future},
    )
    assert launch.status_code == 201, launch.text
    launch_body = launch.json()
    assert launch_body["name"] == "Launch"
    assert launch_body["target_date"] == future
    assert launch_body["completed"] is False
    assert launch_body["overdue"] is False
    assert launch_body["project_id"] == project["id"]

    detail = client.get(f"/api/projects/{project['id']}").json()
    assert detail["updated_at"] == launch_body["updated_at"]

    kickoff = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Kickoff", "target_date": past},
    )
    assert kickoff.status_code == 201, kickoff.text
    assert kickoff.json()["overdue"] is True

    review = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Review", "target_date": past, "completed": True},
    )
    assert review.status_code == 201, review.text
    assert review.json()["completed"] is True
    assert review.json()["overdue"] is False

    today_row = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Checkpoint", "target_date": today.isoformat()},
    )
    assert today_row.status_code == 201, today_row.text
    assert today_row.json()["overdue"] is False

    blank = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "   ", "target_date": future},
    )
    assert blank.status_code == 422

    no_date = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Undated"},
    )
    assert no_date.status_code == 422

    listed = client.get(f"/api/projects/{project['id']}/milestones").json()
    assert listed["total"] == 4
    assert [item["name"] for item in listed["items"]] == [
        "Kickoff",
        "Review",
        "Checkpoint",
        "Launch",
    ]

    done = client.patch(
        f"/api/projects/{project['id']}/milestones/{kickoff.json()['id']}",
        json={"completed": True},
    )
    assert done.status_code == 200, done.text
    assert done.json()["overdue"] is False
    assert done.json()["completed"] is True

    renamed = client.patch(
        f"/api/projects/{project['id']}/milestones/{launch.json()['id']}",
        json={"name": "Go live", "target_date": past},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Go live"
    assert renamed.json()["overdue"] is True

    after_edit = client.get(f"/api/projects/{project['id']}").json()
    assert after_edit["updated_at"] == renamed.json()["updated_at"]

    wrong_project = client.patch(
        f"/api/projects/{other['id']}/milestones/{kickoff.json()['id']}",
        json={"name": "Stolen"},
    )
    assert wrong_project.status_code == 404

    empty_patch = client.patch(
        f"/api/projects/{project['id']}/milestones/{kickoff.json()['id']}",
        json={},
    )
    assert empty_patch.status_code == 422

    assert client.delete(
        f"/api/projects/{other['id']}/milestones/{kickoff.json()['id']}"
    ).status_code == 404
    removed = client.delete(
        f"/api/projects/{project['id']}/milestones/{review.json()['id']}"
    )
    assert removed.status_code == 204
    remaining = client.get(f"/api/projects/{project['id']}/milestones").json()
    assert [item["name"] for item in remaining["items"]] == ["Go live", "Kickoff", "Checkpoint"]
    after_delete = client.get(f"/api/projects/{project['id']}").json()
    assert after_delete["updated_at"] != renamed.json()["updated_at"]


def test_milestones_stay_on_the_project_they_were_added_to(client):
    project = create_project(client, name="Nimbus")
    created = client.post(
        f"/api/projects/{project['id']}/sub-projects",
        json={"name": "Bring-up", "status": "in_progress"},
    )
    assert created.status_code == 201, created.text
    child = created.json()
    day = utcnow().date().isoformat()

    parent_row = client.post(
        f"/api/projects/{project['id']}/milestones",
        json={"name": "Parent gate", "target_date": day},
    )
    assert parent_row.status_code == 201, parent_row.text
    child_row = client.post(
        f"/api/projects/{child['id']}/milestones",
        json={"name": "Child gate", "target_date": day},
    )
    assert child_row.status_code == 201, child_row.text

    parent_items = client.get(f"/api/projects/{project['id']}/milestones").json()["items"]
    child_items = client.get(f"/api/projects/{child['id']}/milestones").json()["items"]
    assert [item["name"] for item in parent_items] == ["Parent gate"]
    assert [item["name"] for item in child_items] == ["Child gate"]

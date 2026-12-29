import base64
from datetime import datetime, timezone
from types import SimpleNamespace

from tests.conftest import create_department, create_designation, create_person, create_project

_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
_PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"

from app.report_html import strip_leading_summary
from app.services.portfolio_report import _status_fields, _status_html, combine_resources


def test_empty_old_report_stays_delayed_without_the_awaiting_line():
    now = datetime(2026, 12, 14, tzinfo=timezone.utc)
    old = SimpleNamespace(body="   ", created_at=datetime(2020, 1, 1, tzinfo=timezone.utc), flag=None)
    fields = _status_fields(old, reports_with_pmo=True, cadence=7, now=now, hide=False)
    assert fields["status_text"] is None
    assert fields["stale"] is True
    assert fields["status_at"] is not None

    recent = SimpleNamespace(body="   ", created_at=now, flag=None)
    current = _status_fields(recent, reports_with_pmo=True, cadence=7, now=now, hide=False)
    assert current["status_text"] is None
    assert current["stale"] is False
    assert current["status_at"] is None


def test_combine_resources_sums_the_same_person():
    rows = combine_resources(
        [{
            "id": 1,
            "name": "Ada",
            "department_name": "Software",
            "designation_name": "",
            "utilization_percent": 60,
        }],
        [
            {
                "id": 1,
                "name": "Ada",
                "department_name": "Software",
                "designation_name": "Staff engineer",
                "utilization_percent": 40,
            },
            {"id": 2, "name": "Grace", "department_name": "Hardware", "utilization_percent": 100},
        ],
    )
    assert rows == [
        {
            "id": 1,
            "name": "Ada",
            "department_name": "Software",
            "designation_name": "Staff engineer",
            "utilization_percent": 100,
        },
        {
            "id": 2,
            "name": "Grace",
            "department_name": "Hardware",
            "designation_name": "",
            "utilization_percent": 100,
        },
    ]


def test_portfolio_report_nests_views_and_skips_closed_work(client):
    department = create_department(client)
    title = create_designation(client, name="Staff engineer")
    ada = create_person(
        client,
        name="Ada Lovelace",
        email="ada@example.com",
        department_id=department["id"],
        designation_id=title["id"],
    )
    grace = create_person(client, name="Grace Hopper", email="grace@example.com", department_id=department["id"])
    companies = client.post(
        "/api/view-sets",
        json={"name": "Companies", "description": "Customer programs"},
    )
    assert companies.status_code == 201, companies.text
    altera = client.post(
        "/api/project-groups",
        json={"name": "Altera", "kind": "workstream", "description": "FPGA work", "view_set_id": companies.json()["id"]},
    )
    software = client.post(
        "/api/project-groups",
        json={"name": "Software", "kind": "workstream", "view_set_id": companies.json()["id"]},
    )
    loose = client.post("/api/project-groups", json={"name": "Bench", "kind": "workstream"})
    assert altera.status_code == 201 and software.status_code == 201 and loose.status_code == 201

    nimbus = create_project(
        client,
        name="Nimbus",
        description="Parent chip",
        status="in_progress",
        group_ids=[altera.json()["id"], software.json()["id"]],
        reports_with_pmo=True,
        report_cadence_days=7,
    )
    for person, utilization in ((ada, 60), (grace, 40)):
        assigned = client.post(
            f"/api/projects/{nimbus['id']}/resources",
            json={"resource_id": person["id"], "utilization_percent": utilization},
        )
        assert assigned.status_code == 200, assigned.text
    bring_up = client.post(
        f"/api/projects/{nimbus['id']}/sub-projects",
        json={"name": "Bring-up", "description": "Board bring-up", "status": "in_progress"},
    )
    skipped = client.post(
        f"/api/projects/{nimbus['id']}/sub-projects",
        json={"name": "Draft work", "status": "assessment"},
    )
    assert bring_up.status_code == 201 and skipped.status_code == 201
    stale = client.post(
        f"/api/projects/{nimbus['id']}/status-reports",
        json={
            "body": "<p>Board is up</p><p>Still blocked</p>",
            "created_at": "2020-01-01T00:00:00Z",
            "flag": "risk",
            "sub_project_id": bring_up.json()["id"],
        },
    )
    assert stale.status_code == 201, stale.text

    radio = create_project(
        client,
        name="Radio",
        description=None,
        status="in_progress",
        group_ids=[software.json()["id"]],
        reports_with_pmo=True,
    )
    fresh = client.post(
        f"/api/projects/{radio['id']}/status-reports",
        json={"body": "On track"},
    )
    assert fresh.status_code == 201, fresh.text

    quiet = create_project(
        client,
        name="Quiet",
        status="in_progress",
        group_ids=[altera.json()["id"]],
        reports_with_pmo=False,
    )
    draft = create_project(
        client,
        name="Draft",
        status="assessment",
        group_ids=[altera.json()["id"]],
    )
    shipped = create_project(
        client,
        name="Shipped",
        status="completed",
        group_ids=[altera.json()["id"]],
        reports_with_pmo=True,
    )
    old = create_project(
        client,
        name="Old",
        status="completed",
        group_ids=[altera.json()["id"]],
    )
    archived = client.post(f"/api/projects/{old['id']}/archive")
    assert archived.status_code == 200, archived.text
    assert shipped["id"] and not shipped.get("archived")
    bench = create_project(
        client,
        name="Bench rig",
        status="closing",
        group_ids=[loose.json()["id"]],
        reports_with_pmo=True,
    )
    assert draft["status"] == "assessment"
    assert quiet["id"] and bench["id"]
    formatted_body = (
        "<p>Ship <strong>Friday</strong></p>"
        "<p><br></p>"
        '<ul><li><span style="color:#dc2626">Blocked</span></li></ul>'
    )
    formatted = client.post(
        f"/api/projects/{bench['id']}/status-reports",
        json={"body": formatted_body},
    )
    assert formatted.status_code == 201, formatted.text

    client.set_roles(["user"])
    report = client.get("/api/portfolio-report")
    assert report.status_code == 200, report.text
    body = report.json()
    assert [group["name"] for group in body["groups"]] == ["Companies", "Workstreams"]
    assert body["groups"][0]["description"] == "Customer programs"
    assert body["groups"][1]["description"] is None

    companies_group = body["groups"][0]
    by_name = {view["name"]: view for view in companies_group["views"]}
    assert list(by_name) == ["Altera", "Software"]

    altera_view = by_name["Altera"]
    assert altera_view["project_count"] == 3
    assert [project["name"] for project in altera_view["projects"]] == ["Nimbus", "Quiet", "Shipped"]
    assert "Old" not in [project["name"] for project in altera_view["projects"]]
    shipped_row = altera_view["projects"][2]
    assert shipped_row["status"] == "completed"
    assert shipped_row["status_label"] == "Completed"
    assert shipped_row["status_text"] == "Awaiting the first status report."
    assert shipped_row["stale"] is True
    assert shipped_row["status_at"] is None
    nimbus_row = altera_view["projects"][0]
    assert nimbus_row["description"] == "Parent chip"
    assert nimbus_row["status_label"] == "In Progress"
    assert nimbus_row["views"] == [
        {
            "id": altera.json()["id"],
            "name": "Altera",
            "kind": "workstream",
            "position": altera.json()["position"],
        },
        {
            "id": software.json()["id"],
            "name": "Software",
            "kind": "workstream",
            "position": software.json()["position"],
        },
    ]
    assert nimbus_row["status_text"] is None
    assert nimbus_row["stale"] is False
    assert nimbus_row["attachments"] == []
    assert [
        (person["name"], person["department_name"], person["designation_name"], person["utilization_percent"])
        for person in nimbus_row["resources"]
    ] == [
        ("Ada Lovelace", "Engineering", "Staff engineer", 60),
        ("Grace Hopper", "Engineering", "", 40),
    ]
    assert [sub["name"] for sub in nimbus_row["sub_projects"]] == ["Bring-up"]
    child = nimbus_row["sub_projects"][0]
    assert child["status_text"] == "<p>Board is up</p><p>Still blocked</p>"
    assert child["flag"] == "risk"
    assert child["flag_label"] == "Risk"
    assert child["stale"] is True
    assert child["attachments"] == []
    assert altera_view["projects"][1]["status_text"] == "Status not available. Reporting is not with PMO."
    assert altera_view["projects"][1]["attachments"] == []
    assert shipped_row["attachments"] == []
    assert altera_view["projects"][1]["views"] == [
        {"id": altera.json()["id"], "name": "Altera", "kind": "workstream", "position": altera.json()["position"]},
    ]

    software_view = by_name["Software"]
    assert [project["name"] for project in software_view["projects"]] == ["Nimbus", "Radio"]
    assert software_view["projects"][0]["views"] == nimbus_row["views"]
    assert software_view["projects"][1]["views"] == [
        {"id": software.json()["id"], "name": "Software", "kind": "workstream", "position": software.json()["position"]},
    ]
    radio_row = software_view["projects"][1]
    assert radio_row["status_text"] == "On track"
    assert radio_row["stale"] is False
    assert radio_row["sub_projects"] == []
    assert radio_row["attachments"] == []

    shared = {person["id"] for person in altera_view["engineers"]} & {
        person["id"] for person in software_view["engineers"]
    }
    assert ada["id"] in shared
    everyone = {person["id"] for view in companies_group["views"] for person in view["engineers"]}
    assert everyone == {ada["id"], grace["id"]}

    loose_group = body["groups"][1]
    assert loose_group["views"][0]["name"] == "Bench"
    assert loose_group["views"][0]["projects"][0]["status_label"] == "Closing"
    assert loose_group["views"][0]["projects"][0]["status_text"] == formatted_body
    assert loose_group["views"][0]["projects"][0]["attachments"] == []


def test_portfolio_report_includes_status_attachments(client, tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_IMAGES_DIR", str(tmp_path / "images"))
    monkeypatch.setenv("REPORT_PDFS_DIR", str(tmp_path / "pdfs"))
    companies = client.post("/api/view-sets", json={"name": "Companies"})
    assert companies.status_code == 201, companies.text
    altera = client.post(
        "/api/project-groups",
        json={"name": "Altera", "kind": "workstream", "view_set_id": companies.json()["id"]},
    )
    assert altera.status_code == 201, altera.text
    group_id = altera.json()["id"]

    radio = create_project(
        client,
        name="Radio",
        status="in_progress",
        group_ids=[group_id],
        reports_with_pmo=True,
    )
    older = client.post(
        f"/api/projects/{radio['id']}/status-reports",
        json={"body": "Earlier note", "created_at": "2020-01-01T00:00:00Z"},
    )
    assert older.status_code == 201, older.text
    stale_image = client.post(
        f"/api/projects/{radio['id']}/status-reports/{older.json()['id']}/images",
        files={"file": ("old.png", _PNG, "image/png")},
    )
    assert stale_image.status_code == 201, stale_image.text
    current = client.post(
        f"/api/projects/{radio['id']}/status-reports",
        json={"body": "On track"},
    )
    assert current.status_code == 201, current.text
    image = client.post(
        f"/api/projects/{radio['id']}/status-reports/{current.json()['id']}/images",
        files={"file": ("board.png", _PNG, "image/png")},
    )
    pdf = client.post(
        f"/api/projects/{radio['id']}/status-reports/{current.json()['id']}/pdfs",
        files={"file": ("notes.pdf", _PDF, "application/pdf")},
    )
    assert image.status_code == 201, image.text
    assert pdf.status_code == 201, pdf.text

    nimbus = create_project(
        client,
        name="Nimbus",
        status="in_progress",
        group_ids=[group_id],
        reports_with_pmo=True,
    )
    bring_up = client.post(
        f"/api/projects/{nimbus['id']}/sub-projects",
        json={"name": "Bring-up", "status": "in_progress"},
    )
    assert bring_up.status_code == 201, bring_up.text
    child_report = client.post(
        f"/api/projects/{nimbus['id']}/status-reports",
        json={"body": "Board is up", "sub_project_id": bring_up.json()["id"]},
    )
    assert child_report.status_code == 201, child_report.text
    child_image = client.post(
        f"/api/projects/{nimbus['id']}/status-reports/{child_report.json()['id']}/images",
        files={"file": ("scope.png", _PNG, "image/png")},
    )
    assert child_image.status_code == 201, child_image.text

    create_project(
        client,
        name="Quiet",
        status="in_progress",
        group_ids=[group_id],
        reports_with_pmo=False,
    )

    client.set_roles(["user"])
    report = client.get("/api/portfolio-report")
    assert report.status_code == 200, report.text
    projects = {row["name"]: row for row in report.json()["groups"][0]["views"][0]["projects"]}

    assert projects["Radio"]["attachments"] == [
        {
            "id": image.json()["id"],
            "filename": "board.png",
            "kind": "image",
            "report_id": current.json()["id"],
            "project_id": radio["id"],
        },
        {
            "id": pdf.json()["id"],
            "filename": "notes.pdf",
            "kind": "pdf",
            "report_id": current.json()["id"],
            "project_id": radio["id"],
        },
    ]
    assert projects["Nimbus"]["attachments"] == []
    child = projects["Nimbus"]["sub_projects"][0]
    assert child["attachments"] == [
        {
            "id": child_image.json()["id"],
            "filename": "scope.png",
            "kind": "image",
            "report_id": child_report.json()["id"],
            "project_id": nimbus["id"],
        }
    ]
    assert projects["Quiet"]["attachments"] == []


def test_export_omits_leading_summary_label():
    cases = [
        (
            "Summary: The RV is released. See summary.txt.",
            "The RV is released. See summary.txt.",
        ),
        ("Summary\nThe team is working.", "The team is working."),
        ("<p><strong>Summary</strong></p>", ""),
        ("On track", "On track"),
        (
            "Summary of the migration is still open",
            "Summary of the migration is still open",
        ),
        (
            "<p><strong>Summary:</strong></p><p>RTL drop is in.</p>",
            "<p>RTL drop is in.</p>",
        ),
        (
            "<strong>Summary</strong><p>The team is working.</p><br><b>Engineering Status</b>",
            "<p>The team is working.</p><br><b>Engineering Status</b>",
        ),
        (
            "<p><strong>Summary:</strong><br>\nTeam is on the 0.2 drop.</p>",
            "<p>Team is on the 0.2 drop.</p>",
        ),
        (
            '<p><span style="color:#dc2626">Summary: </span>Keep this</p>',
            "<p>Keep this</p>",
        ),
        (
            "<p>Done.</p><p><strong>Summary:</strong> later</p>",
            "<p>Done.</p><p><strong>Summary:</strong> later</p>",
        ),
    ]
    for source, expected in cases:
        assert strip_leading_summary(source) == expected
        assert _status_html(source) == expected


def test_portfolio_report_omits_leading_summary(client):
    group = client.post("/api/project-groups", json={"name": "Bench", "kind": "workstream"})
    assert group.status_code == 201, group.text
    labeled = create_project(
        client,
        name="Labeled",
        status="in_progress",
        group_ids=[group.json()["id"]],
        reports_with_pmo=True,
    )
    body = "<p><strong>Summary:</strong></p><p>RTL drop is in.</p>"
    created = client.post(
        f"/api/projects/{labeled['id']}/status-reports",
        json={"body": body},
    )
    assert created.status_code == 201, created.text
    assert created.json()["body"] == body

    report = client.get("/api/portfolio-report")
    assert report.status_code == 200, report.text
    row = report.json()["groups"][0]["views"][0]["projects"][0]
    assert row["name"] == "Labeled"
    assert row["status_text"] == "<p>RTL drop is in.</p>"


def test_portfolio_report_as_of_ignores_later_reports(client):
    group = client.post("/api/project-groups", json={"name": "Bench", "kind": "workstream"})
    assert group.status_code == 201, group.text
    group_id = group.json()["id"]

    def project(name):
        return create_project(
            client,
            name=name,
            status="in_progress",
            group_ids=[group_id],
            reports_with_pmo=True,
            report_cadence_days=7,
        )

    def report(owner, body, created_at, **extra):
        created = client.post(
            f"/api/projects/{owner['id']}/status-reports",
            json={"body": body, "created_at": created_at, **extra},
        )
        assert created.status_code == 201, created.text
        return created.json()

    def exported(as_of=None):
        params = {"as_of": as_of} if as_of else {}
        response = client.get("/api/portfolio-report", params=params)
        assert response.status_code == 200, response.text
        return {row["name"]: row for row in response.json()["groups"][0]["views"][0]["projects"]}

    radio = project("Radio")
    report(radio, "Started", "2020-03-01T00:00:00Z")
    chosen = report(radio, "On track", "2020-03-10T18:00:00Z", flag="risk")
    image = client.post(
        f"/api/projects/{radio['id']}/status-reports/{chosen['id']}/images",
        files={"file": ("board.png", _PNG, "image/png")},
    )
    assert image.status_code == 201, image.text
    report(radio, "Finished", "2020-03-11T00:00:00Z")

    nimbus = project("Nimbus")
    child = client.post(
        f"/api/projects/{nimbus['id']}/sub-projects",
        json={"name": "Bring-up", "status": "in_progress"},
    )
    assert child.status_code == 201, child.text
    child_id = child.json()["id"]
    report(nimbus, "Board is up", "2020-03-09T00:00:00Z", sub_project_id=child_id)
    report(nimbus, "Board shipped", "2020-03-12T00:00:00Z", sub_project_id=child_id)

    later = project("Later")
    report(later, "Kicked off", "2020-03-15T00:00:00Z")

    rows = exported("2020-03-10")
    assert rows["Radio"]["status_text"] == "On track"
    assert rows["Radio"]["flag"] == "risk"
    assert rows["Radio"]["stale"] is False
    assert [item["report_id"] for item in rows["Radio"]["attachments"]] == [chosen["id"]]
    assert rows["Nimbus"]["sub_projects"][0]["status_text"] == "Board is up"
    assert rows["Later"]["status_text"] == "Awaiting the first status report."

    assert exported("2020-03-09")["Radio"]["stale"] is True
    assert exported()["Radio"]["status_text"] == "Finished"
    assert client.get("/api/portfolio-report", params={"as_of": "soon"}).status_code == 422

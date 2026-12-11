from tests.conftest import create_company, create_department, create_designation, create_person, create_project


def _assign(client, project_id, resource_id, **extra):
    response = client.post(
        f"/api/projects/{project_id}/resources",
        json={"resource_id": resource_id, **extra},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_resource_report_groups_live_assignments(client):
    software = create_department(client, name="Software")
    hardware = create_department(client, name="Hardware")
    create_department(client, name="Empty bench")
    title = create_designation(client, name="Staff engineer")
    arm = create_company(client, name="ARM")
    ada = create_person(
        client,
        name="Ada Lovelace",
        email="ada@example.com",
        department_id=software["id"],
        designation_id=title["id"],
        location="KHI",
        company_ids=[arm["id"]],
    )
    grace = create_person(
        client,
        name="Grace Hopper",
        email="grace@example.com",
        department_id=hardware["id"],
    )
    left = create_person(
        client,
        name="Left Early",
        email="left@example.com",
        department_id=software["id"],
    )

    nimbus = create_project(client, name="Nimbus")
    orbit = create_project(client, name="Orbit")
    legacy = create_project(client, name="Legacy", status="completed")
    _assign(client, nimbus["id"], ada["id"], project_role="lead", utilization_percent=60)
    _assign(client, orbit["id"], ada["id"], utilization_percent=40)
    _assign(client, legacy["id"], ada["id"], utilization_percent=25)
    _assign(client, nimbus["id"], grace["id"], utilization_percent=100)
    _assign(client, nimbus["id"], left["id"])
    marked = client.patch(f"/api/resources/{left['id']}", json={"resigned": True})
    assert marked.status_code == 200, marked.text
    archived = client.post(f"/api/projects/{legacy['id']}/archive")
    assert archived.status_code == 200, archived.text

    report = client.get("/api/resource-report")
    assert report.status_code == 200, report.text
    body = report.json()
    assert body["resigned"] is False
    assert [row["name"] for row in body["departments"]] == ["Hardware", "Software"]

    hardware = body["departments"][0]
    assert [person["name"] for person in hardware["people"]] == ["Grace Hopper"]
    assert hardware["people"][0]["designation_name"] == ""
    assert hardware["people"][0]["companies"] == []
    assert hardware["people"][0]["utilization_percent"] == 100

    software_people = body["departments"][1]["people"]
    assert [person["name"] for person in software_people] == ["Ada Lovelace"]
    ada_row = software_people[0]
    assert ada_row["location"] == "KHI"
    assert ada_row["designation_name"] == "Staff engineer"
    assert ada_row["companies"] == [{"id": arm["id"], "name": "ARM"}]
    assert ada_row["utilization_percent"] == 100
    assert [(item["project_name"], item["project_role"], item["project_role_label"], item["utilization_percent"]) for item in ada_row["assignments"]] == [
        ("Nimbus", "lead", "Lead", 60),
        ("Orbit", "member", "Member", 40),
    ]

    resigned = client.get("/api/resource-report", params={"resigned": True})
    assert resigned.status_code == 200, resigned.text
    resigned_body = resigned.json()
    assert resigned_body["resigned"] is True
    assert [row["name"] for row in resigned_body["departments"]] == ["Software"]
    assert [person["name"] for person in resigned_body["departments"][0]["people"]] == ["Left Early"]

    client.set_roles(["user"])
    assert client.get("/api/resource-report").status_code == 200
    client.set_roles([])
    assert client.get("/api/resource-report").status_code == 403

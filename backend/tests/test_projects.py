from tests.conftest import create_department, create_person, create_project


def test_project_defaults_and_assignment_role(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    grace = create_person(
        client, name="Grace", email="grace@example.com", department_id=department["id"]
    )

    project = create_project(client, name="Nimbus", description="  First chip  ")
    assert project["status"] == "assessment"
    assert project["description"] == "First chip"
    assert project["assignment_count"] == 0

    assigned = client.post(f"/api/projects/{project['id']}/resources", json={"resource_id": ada["id"]})
    assert assigned.status_code == 200, assigned.text
    body = assigned.json()
    assert body["assignments"][0]["project_role"] == "member"
    assert body["assignments"][0]["department_name"] == "Engineering"
    assert body["assignment_count"] == 1

    again = client.post(f"/api/projects/{project['id']}/resources", json={"resource_id": ada["id"]})
    assert again.status_code == 409

    lead = client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": grace["id"], "project_role": "lead"},
    )
    assert lead.status_code == 200
    roles = {row["email"]: row["project_role"] for row in lead.json()["assignments"]}
    assert roles == {"ada@example.com": "member", "grace@example.com": "lead"}

    changed = client.patch(
        f"/api/projects/{project['id']}/resources/{grace['id']}",
        json={"project_role": "director"},
    )
    assert changed.status_code == 200
    director = next(row for row in changed.json()["assignments"] if row["resource_id"] == grace["id"])
    assert director["project_role"] == "director"

    removed = client.delete(f"/api/projects/{project['id']}/resources/{ada['id']}")
    assert removed.status_code == 200
    assert [row["resource_id"] for row in removed.json()["assignments"]] == [grace["id"]]

    person = client.get(f"/api/resources/{grace['id']}").json()
    assert person["assignments"] == [
        {"project_id": project["id"], "project_name": "Nimbus", "project_role": "director"}
    ]


def test_invalid_project_role_is_rejected(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    project = create_project(client)
    response = client.post(
        f"/api/projects/{project['id']}/resources",
        json={"resource_id": person["id"], "project_role": "owner"},
    )
    assert response.status_code == 422


def test_project_can_be_blocked(client):
    project = create_project(client, name="Nimbus")
    catalog = client.get("/api/lifecycle")
    assert catalog.status_code == 200
    assert {"code": "blocked", "label": "Blocked"} in catalog.json()

    blocked = client.patch(f"/api/projects/{project['id']}", json={"status": "blocked"})
    assert blocked.status_code == 200, blocked.text
    assert blocked.json()["status"] == "blocked"

    reopened = client.patch(f"/api/projects/{project['id']}", json={"status": "in_progress"})
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "in_progress"


def test_project_can_be_dormant(client):
    project = create_project(client, name="Nimbus")
    catalog = client.get("/api/lifecycle")
    assert catalog.status_code == 200
    assert {"code": "dormant", "label": "Dormant"} in catalog.json()

    dormant = client.patch(f"/api/projects/{project['id']}", json={"status": "dormant"})
    assert dormant.status_code == 200, dormant.text
    assert dormant.json()["status"] == "dormant"

    resumed = client.patch(f"/api/projects/{project['id']}", json={"status": "in_progress"})
    assert resumed.status_code == 200
    assert resumed.json()["status"] == "in_progress"


def test_project_search_update_and_delete(client):
    alpha = create_project(client, name="Alpha", description="Radio work")
    create_project(client, name="Beta")
    found = client.get("/api/projects", params={"q": "radio"})
    assert [row["name"] for row in found.json()] == ["Alpha"]

    updated = client.patch(
        f"/api/projects/{alpha['id']}",
        json={"status": "in_progress", "description": None},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "in_progress"
    assert updated.json()["description"] is None

    assert client.delete(f"/api/projects/{alpha['id']}").status_code == 204
    assert client.get(f"/api/projects/{alpha['id']}").status_code == 404


def test_a_project_can_sit_in_several_views(client):
    alpha = create_project(client, name="Alpha")
    beta = create_project(client, name="Beta")
    chips = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream", "description": "Silicon"})
    radio = client.post("/api/project-groups", json={"name": "Radio", "kind": "workstream"})
    labs = client.post("/api/project-groups", json={"name": "Labs", "kind": "workstream"})
    assert chips.status_code == 201, chips.text
    chips_id = chips.json()["id"]
    radio_id = radio.json()["id"]
    labs_id = labs.json()["id"]

    duplicate = client.post("/api/project-groups", json={"name": "chips", "kind": "workstream"})
    assert duplicate.status_code == 409

    placed = client.put(
        f"/api/projects/{alpha['id']}/groups",
        json={"group_ids": [radio_id, chips_id]},
    )
    assert placed.status_code == 200, placed.text
    assert [group["name"] for group in placed.json()["groups"]] == ["Chips", "Radio"]

    created = create_project(client, name="Gamma", group_ids=[chips_id])
    assert [group["name"] for group in created["groups"]] == ["Chips"]

    in_chips = client.get("/api/projects", params={"group_id": chips_id})
    in_radio = client.get("/api/projects", params={"group_id": radio_id})
    assert {row["name"] for row in in_chips.json()} == {"Gamma", "Alpha"}
    assert [row["name"] for row in in_radio.json()] == ["Alpha"]

    moved = client.post(
        f"/api/projects/{alpha['id']}/groups/move",
        json={"from_group_id": chips_id, "to_group_id": labs_id},
    )
    assert moved.status_code == 200, moved.text
    assert [group["name"] for group in moved.json()["groups"]] == ["Radio", "Labs"]
    assert [row["name"] for row in client.get("/api/projects", params={"group_id": chips_id}).json()] == ["Gamma"]
    assert [row["name"] for row in client.get("/api/projects", params={"group_id": labs_id}).json()] == ["Alpha"]

    missing = client.post(
        f"/api/projects/{beta['id']}/groups/move",
        json={"from_group_id": chips_id, "to_group_id": labs_id},
    )
    assert missing.status_code == 404

    cleared = client.put(f"/api/projects/{alpha['id']}/groups", json={"group_ids": []})
    assert cleared.status_code == 200
    assert cleared.json()["groups"] == []
    assert client.get(f"/api/projects/{alpha['id']}").status_code == 200
    ungrouped = client.get("/api/projects", params={"ungrouped": True})
    assert "Alpha" in [row["name"] for row in ungrouped.json()]
    assert "Gamma" not in [row["name"] for row in ungrouped.json()]

    assert client.delete(f"/api/project-groups/{chips_id}").status_code == 204
    gamma = client.get(f"/api/projects/{created['id']}")
    assert gamma.status_code == 200
    assert gamma.json()["groups"] == []

    both = client.get("/api/projects", params={"group_id": labs_id, "ungrouped": True})
    assert both.status_code == 422
    assert client.get("/api/projects", params={"group_id": 9999}).status_code == 404

    client.set_roles(["user"])
    assert client.get("/api/project-groups").status_code == 200
    assert client.post("/api/project-groups", json={"name": "Nope", "kind": "workstream"}).status_code == 403
    forbidden = client.put(f"/api/projects/{beta['id']}/groups", json={"group_ids": [labs_id]})
    assert forbidden.status_code == 403
    forbidden_move = client.post(
        f"/api/projects/{beta['id']}/groups/move",
        json={"from_group_id": labs_id, "to_group_id": radio_id},
    )
    assert forbidden_move.status_code == 403


def test_project_list_filters_by_resource(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    grace = create_person(
        client, name="Grace", email="grace@example.com", department_id=department["id"]
    )
    active = create_project(client, name="Nimbus")
    stored = create_project(client, name="Orbit")
    other = create_project(client, name="Relay")
    assert client.post(f"/api/projects/{active['id']}/resources", json={"resource_id": ada["id"]}).status_code == 200
    assert client.post(f"/api/projects/{stored['id']}/resources", json={"resource_id": ada["id"]}).status_code == 200
    assert client.post(f"/api/projects/{other['id']}/resources", json={"resource_id": grace["id"]}).status_code == 200

    completed = client.patch(f"/api/projects/{stored['id']}", json={"status": "completed"})
    assert completed.status_code == 200
    archived = client.post(f"/api/projects/{stored['id']}/archive")
    assert archived.status_code == 200

    listed = client.get("/api/projects", params={"resource_id": ada["id"]})
    assert listed.status_code == 200
    assert {row["name"] for row in listed.json()} == {"Nimbus", "Orbit"}
    orbit = next(row for row in listed.json() if row["name"] == "Orbit")
    assert orbit["archived"] is True

    nimbus = client.get(f"/api/projects/{active['id']}").json()
    ada_on_nimbus = next(row for row in nimbus["assignments"] if row["resource_id"] == ada["id"])
    assert ada_on_nimbus["project_count"] == 1
    person = client.get(f"/api/resources/{ada['id']}").json()
    assert [item["project_name"] for item in person["assignments"]] == ["Nimbus"]

    open_list = client.get("/api/projects")
    assert "Orbit" not in {row["name"] for row in open_list.json()}
    assert "Relay" in {row["name"] for row in open_list.json()}

    missing = client.get("/api/projects", params={"resource_id": 9999})
    assert missing.status_code == 404


def test_project_list_skips_assignment_graphs(client):
    department = create_department(client)
    person = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    project = create_project(client, name="Nimbus")
    assigned = client.post(f"/api/projects/{project['id']}/resources", json={"resource_id": person["id"]})
    assert assigned.status_code == 200

    listed = client.get("/api/projects")
    assert listed.status_code == 200
    row = next(item for item in listed.json() if item["id"] == project["id"])
    assert row["resource_count"] == 1
    assert row["assignment_count"] == 1
    assert "assignments" not in row
    assert "contributions" not in row

    detail = client.get(f"/api/projects/{project['id']}")
    assert detail.status_code == 200
    assert [item["resource_id"] for item in detail.json()["assignments"]] == [person["id"]]
    assert detail.json()["contributions"] == []


def test_reader_cannot_change_an_assignment(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    project = create_project(client)
    client.post(f"/api/projects/{project['id']}/resources", json={"resource_id": person["id"], "project_role": "lead"})

    client.set_roles(["user"])
    detail = client.get(f"/api/projects/{project['id']}")
    assert detail.status_code == 200
    assert detail.json()["assignments"][0]["project_role"] == "lead"
    forbidden = client.patch(
        f"/api/projects/{project['id']}/resources/{person['id']}",
        json={"project_role": "member"},
    )
    assert forbidden.status_code == 403


def test_resigned_person_stays_assigned_but_cannot_be_added(client):
    department = create_department(client)
    ada = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    grace = create_person(
        client, name="Grace", email="grace@example.com", department_id=department["id"]
    )
    assert ada["resigned"] is False

    listed = client.get("/api/resources")
    assert {row["name"] for row in listed.json()} == {"Ada", "Grace"}

    current = create_project(client, name="Nimbus")
    other = create_project(client, name="Orbit")
    assigned = client.post(f"/api/projects/{current['id']}/resources", json={"resource_id": ada["id"]})
    assert assigned.status_code == 200

    resigned = client.patch(f"/api/resources/{ada['id']}", json={"resigned": True})
    assert resigned.status_code == 200
    assert resigned.json()["resigned"] is True
    assert resigned.json()["assignments"][0]["project_id"] == current["id"]

    hidden = client.get("/api/resources")
    assert [row["name"] for row in hidden.json()] == ["Grace"]
    shown = client.get("/api/resources", params={"include_resigned": True})
    assert {row["name"] for row in shown.json()} == {"Ada", "Grace"}
    only = client.get("/api/resources", params={"resigned_only": True})
    assert [row["name"] for row in only.json()] == ["Ada"]
    both = client.get("/api/resources", params={"include_resigned": True, "resigned_only": True})
    assert [row["name"] for row in both.json()] == ["Ada"]

    still = client.get(f"/api/projects/{current['id']}")
    assert still.json()["assignments"][0]["resource_id"] == ada["id"]
    assert still.json()["assignments"][0]["resigned"] is True
    assert still.json()["resource_count"] == 0
    assert still.json()["assignment_count"] == 0
    listed_projects = client.get("/api/projects")
    nimbus = next(item for item in listed_projects.json() if item["id"] == current["id"])
    assert nimbus["resource_count"] == 0
    assert nimbus["assignment_count"] == 0

    active = client.post(f"/api/projects/{current['id']}/resources", json={"resource_id": grace["id"]})
    assert active.status_code == 200
    with_grace = active.json()
    assert with_grace["resource_count"] == 1
    assert with_grace["assignment_count"] == 1
    assert {row["resource_id"] for row in with_grace["assignments"]} == {ada["id"], grace["id"]}
    assert next(row for row in with_grace["assignments"] if row["resource_id"] == ada["id"])["resigned"] is True

    blocked = client.post(f"/api/projects/{other['id']}/resources", json={"resource_id": ada["id"]})
    assert blocked.status_code == 409
    assert blocked.json()["detail"] == "That person has resigned"

    moved = client.post(
        f"/api/projects/{current['id']}/resources/{ada['id']}/move",
        json={"to_project_id": other["id"]},
    )
    assert moved.status_code == 409
    assert client.get(f"/api/projects/{current['id']}").json()["assignments"][0]["resource_id"] == ada["id"]

    kept = client.patch(
        f"/api/projects/{current['id']}/resources/{ada['id']}",
        json={"utilization_percent": 40},
    )
    assert kept.status_code == 200
    assert kept.json()["assignments"][0]["utilization_percent"] == 40

    cleared = client.patch(f"/api/resources/{ada['id']}", json={"resigned": False})
    assert cleared.status_code == 200
    empty = client.get("/api/resources", params={"resigned_only": True})
    assert empty.json() == []
    added = client.post(f"/api/projects/{other['id']}/resources", json={"resource_id": ada["id"]})
    assert added.status_code == 200
    assert {row["resource_id"] for row in added.json()["assignments"]} == {ada["id"]}
    assert grace["id"] not in {row["resource_id"] for row in added.json()["assignments"]}


def test_multi_project_filter_keeps_people_on_more_than_one_project(client):
    department = create_department(client)
    shared = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    single = create_person(
        client, name="Grace", email="grace@example.com", department_id=department["id"]
    )
    create_person(client, name="Lin", email="lin@example.com", department_id=department["id"])
    mixed = create_person(client, name="Mina", email="mina@example.com", department_id=department["id"])
    stored_only = create_person(
        client, name="Otto", email="otto@example.com", department_id=department["id"]
    )
    nimbus = create_project(client, name="Nimbus")
    orbit = create_project(client, name="Orbit")
    legacy = create_project(client, name="Legacy", status="completed")

    assert client.post(
        f"/api/projects/{nimbus['id']}/resources", json={"resource_id": shared["id"]}
    ).status_code == 200
    assert client.post(
        f"/api/projects/{orbit['id']}/resources", json={"resource_id": shared["id"]}
    ).status_code == 200
    assert client.post(
        f"/api/projects/{nimbus['id']}/resources", json={"resource_id": single["id"]}
    ).status_code == 200
    assert client.post(
        f"/api/projects/{nimbus['id']}/resources", json={"resource_id": mixed["id"]}
    ).status_code == 200
    assert client.post(
        f"/api/projects/{legacy['id']}/resources", json={"resource_id": mixed["id"]}
    ).status_code == 200
    assert client.post(
        f"/api/projects/{legacy['id']}/resources", json={"resource_id": stored_only["id"]}
    ).status_code == 200
    assert client.post(f"/api/projects/{legacy['id']}/archive").status_code == 200

    everyone = client.get("/api/resources")
    assert {row["name"] for row in everyone.json()} == {"Ada", "Grace", "Lin", "Mina", "Otto"}

    multiple = client.get("/api/resources", params={"project_count": "multiple"})
    assert multiple.status_code == 200
    assert [row["name"] for row in multiple.json()] == ["Ada"]
    assert len(multiple.json()[0]["assignments"]) == 2

    one = client.get("/api/resources", params={"project_count": "single"})
    assert [row["name"] for row in one.json()] == ["Grace", "Mina"]
    mina = next(row for row in one.json() if row["name"] == "Mina")
    assert [item["project_name"] for item in mina["assignments"]] == ["Nimbus"]

    none = client.get("/api/resources", params={"project_count": "none"})
    assert [row["name"] for row in none.json()] == ["Lin", "Otto"]
    assert all(row["assignments"] == [] for row in none.json())

    invalid = client.get("/api/resources", params={"project_count": "many"})
    assert invalid.status_code == 422


def _group_by_name(payload):
    return {row["name"]: row for row in payload["groups"]}


def test_a_view_can_group_projects_into_sections(client):
    alpha = create_project(client, name="Alpha")
    beta = create_project(client, name="Beta")
    chips = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream"}).json()
    radio = client.post("/api/project-groups", json={"name": "Radio", "kind": "workstream"}).json()
    placed = client.put(
        f"/api/projects/{alpha['id']}/groups",
        json={"group_ids": [chips["id"], radio["id"]]},
    )
    assert placed.status_code == 200

    assert client.post("/api/project-groups/9999/sections", json={"name": "Bring-up"}).status_code == 404

    first = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "  Bring-up  "})
    assert first.status_code == 201, first.text
    bringup = first.json()
    assert bringup["name"] == "Bring-up"
    assert bringup["group_id"] == chips["id"]
    assert bringup["position"] == 0

    duplicate = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "bring-up"})
    assert duplicate.status_code == 409

    other_view = client.post(f"/api/project-groups/{radio['id']}/sections", json={"name": "Bring-up"})
    assert other_view.status_code == 201, other_view.text
    radio_section = other_view.json()

    second = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "Tapeout"})
    assert second.status_code == 201, second.text
    tapeout = second.json()
    assert tapeout["position"] == 1
    listed = client.get(f"/api/project-groups/{chips['id']}/sections")
    assert [row["name"] for row in listed.json()] == ["Bring-up", "Tapeout"]

    moved = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": bringup["id"]},
    )
    assert moved.status_code == 200, moved.text
    groups = _group_by_name(moved.json())
    assert groups["Chips"]["section_id"] == bringup["id"]
    assert groups["Chips"]["section_name"] == "Bring-up"
    assert groups["Radio"]["section_id"] is None
    assert groups["Radio"]["section_name"] is None

    kept = client.put(
        f"/api/projects/{alpha['id']}/groups",
        json={"group_ids": [radio["id"], chips["id"]]},
    )
    assert kept.status_code == 200
    assert _group_by_name(kept.json())["Chips"]["section_id"] == bringup["id"]

    in_chips = client.get("/api/projects", params={"group_id": chips["id"]})
    listed_groups = _group_by_name(in_chips.json()[0])
    assert listed_groups["Chips"]["section_name"] == "Bring-up"
    assert listed_groups["Radio"]["section_id"] is None

    foreign = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": radio_section["id"]},
    )
    assert foreign.status_code == 404

    shifted = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": tapeout["id"]},
    )
    assert shifted.status_code == 200, shifted.text
    assert _group_by_name(shifted.json())["Chips"]["section_name"] == "Tapeout"

    cleared = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": None},
    )
    assert cleared.status_code == 200, cleared.text
    assert _group_by_name(cleared.json())["Chips"]["section_id"] is None

    restored = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": bringup["id"]},
    )
    assert restored.status_code == 200
    assert client.delete(f"/api/project-groups/{chips['id']}/sections/{bringup['id']}").status_code == 204
    after = client.get(f"/api/projects/{alpha['id']}")
    assert after.status_code == 200
    assert {row["name"] for row in after.json()["groups"]} == {"Chips", "Radio"}
    assert _group_by_name(after.json())["Chips"]["section_id"] is None
    remaining = client.get(f"/api/project-groups/{chips['id']}/sections")
    assert [row["name"] for row in remaining.json()] == ["Tapeout"]

    renamed = client.patch(
        f"/api/project-groups/{chips['id']}/sections/{tapeout['id']}",
        json={"name": "Silicon"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Silicon"
    assert client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": 9999},
    ).status_code == 404
    assert client.patch(
        f"/api/projects/{beta['id']}/groups/{chips['id']}",
        json={"section_id": tapeout["id"]},
    ).status_code == 404

    client.set_roles(["user"])
    assert client.get(f"/api/project-groups/{chips['id']}/sections").status_code == 200
    assert client.post(
        f"/api/project-groups/{chips['id']}/sections",
        json={"name": "Nope"},
    ).status_code == 403
    forbidden = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": None},
    )
    assert forbidden.status_code == 403


def test_all_sections_are_separate_from_view_sections(client):
    alpha = create_project(client, name="Alpha")
    chips = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream"}).json()
    view_section = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "Bring-up"})
    assert view_section.status_code == 201, view_section.text
    placed = client.put(f"/api/projects/{alpha['id']}/groups", json={"group_ids": [chips["id"]]})
    assert placed.status_code == 200
    in_view = client.patch(
        f"/api/projects/{alpha['id']}/groups/{chips['id']}",
        json={"section_id": view_section.json()["id"]},
    )
    assert in_view.status_code == 200

    first = client.post("/api/project-sections", json={"name": "  Bring-up  "})
    assert first.status_code == 201, first.text
    active = first.json()
    assert active["name"] == "Bring-up"
    assert active["position"] == 0
    assert client.post("/api/project-sections", json={"name": "bring-up"}).status_code == 409

    second = client.post("/api/project-sections", json={"name": "Hold"})
    assert second.status_code == 201, second.text
    hold = second.json()
    assert hold["position"] == 1
    listed = client.get("/api/project-sections")
    assert [row["name"] for row in listed.json()] == ["Bring-up", "Hold"]

    moved = client.patch(f"/api/projects/{alpha['id']}/section", json={"section_id": active["id"]})
    assert moved.status_code == 200, moved.text
    assert moved.json()["section_id"] == active["id"]
    assert moved.json()["section_name"] == "Bring-up"
    chips_group = next(row for row in moved.json()["groups"] if row["name"] == "Chips")
    assert chips_group["section_id"] == view_section.json()["id"]
    assert chips_group["section_name"] == "Bring-up"

    on_all = client.get("/api/projects")
    listed_alpha = next(row for row in on_all.json() if row["name"] == "Alpha")
    assert listed_alpha["section_name"] == "Bring-up"

    shifted = client.patch(f"/api/projects/{alpha['id']}/section", json={"section_id": hold["id"]})
    assert shifted.status_code == 200, shifted.text
    assert shifted.json()["section_name"] == "Hold"
    still_view = next(row for row in shifted.json()["groups"] if row["name"] == "Chips")
    assert still_view["section_name"] == "Bring-up"

    cleared = client.patch(f"/api/projects/{alpha['id']}/section", json={"section_id": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["section_id"] is None
    assert cleared.json()["section_name"] is None

    restored = client.patch(f"/api/projects/{alpha['id']}/section", json={"section_id": active["id"]})
    assert restored.status_code == 200
    assert client.delete(f"/api/project-sections/{active['id']}").status_code == 204
    after = client.get(f"/api/projects/{alpha['id']}")
    assert after.status_code == 200
    assert after.json()["section_id"] is None
    assert next(row for row in after.json()["groups"] if row["name"] == "Chips")["section_name"] == "Bring-up"
    assert [row["name"] for row in client.get("/api/project-sections").json()] == ["Hold"]

    assert client.patch(
        f"/api/projects/{alpha['id']}/section",
        json={"section_id": 9999},
    ).status_code == 404

    client.set_roles(["user"])
    assert client.get("/api/project-sections").status_code == 200
    assert client.post("/api/project-sections", json={"name": "Nope"}).status_code == 403
    assert client.patch(
        f"/api/projects/{alpha['id']}/section",
        json={"section_id": None},
    ).status_code == 403


def test_sections_can_move_up_and_down(client):
    chips = client.post("/api/project-groups", json={"name": "Chips", "kind": "workstream"}).json()
    radio = client.post("/api/project-groups", json={"name": "Radio", "kind": "workstream"}).json()
    bringup = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "Bring-up"}).json()
    tapeout = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "Tapeout"}).json()
    hold = client.post(f"/api/project-groups/{chips['id']}/sections", json={"name": "Hold"}).json()
    client.post(f"/api/project-groups/{radio['id']}/sections", json={"name": "Bring-up"})

    up = client.post(
        f"/api/project-groups/{chips['id']}/sections/{hold['id']}/move",
        json={"direction": "up"},
    )
    assert up.status_code == 200, up.text
    assert [row["name"] for row in up.json()] == ["Bring-up", "Hold", "Tapeout"]
    assert [row["position"] for row in up.json()] == [0, 1, 2]

    down = client.post(
        f"/api/project-groups/{chips['id']}/sections/{bringup['id']}/move",
        json={"direction": "down"},
    )
    assert down.status_code == 200, down.text
    assert [row["name"] for row in down.json()] == ["Hold", "Bring-up", "Tapeout"]

    edge = client.post(
        f"/api/project-groups/{chips['id']}/sections/{hold['id']}/move",
        json={"direction": "up"},
    )
    assert edge.status_code == 200, edge.text
    assert [row["name"] for row in edge.json()] == ["Hold", "Bring-up", "Tapeout"]
    listed = client.get(f"/api/project-groups/{chips['id']}/sections")
    assert [row["name"] for row in listed.json()] == ["Hold", "Bring-up", "Tapeout"]

    assert client.post(
        f"/api/project-groups/{chips['id']}/sections/{tapeout['id']}/move",
        json={"direction": "sideways"},
    ).status_code == 422
    assert client.post(
        f"/api/project-groups/{chips['id']}/sections/9999/move",
        json={"direction": "up"},
    ).status_code == 404
    assert client.post(
        f"/api/project-groups/{radio['id']}/sections/{tapeout['id']}/move",
        json={"direction": "down"},
    ).status_code == 404
    assert [row["name"] for row in client.get(f"/api/project-groups/{radio['id']}/sections").json()] == ["Bring-up"]

    client.set_roles(["user"])
    assert client.post(
        f"/api/project-groups/{chips['id']}/sections/{hold['id']}/move",
        json={"direction": "down"},
    ).status_code == 403


def test_all_sections_can_move_up_and_down(client):
    first = client.post("/api/project-sections", json={"name": "Bring-up"}).json()
    client.post("/api/project-sections", json={"name": "Hold"})
    third = client.post("/api/project-sections", json={"name": "Tapeout"}).json()

    moved = client.post(f"/api/project-sections/{third['id']}/move", json={"direction": "up"})
    assert moved.status_code == 200, moved.text
    assert [row["name"] for row in moved.json()] == ["Bring-up", "Tapeout", "Hold"]
    assert [row["name"] for row in client.get("/api/project-sections").json()] == ["Bring-up", "Tapeout", "Hold"]

    assert client.post(
        f"/api/project-sections/9999/move",
        json={"direction": "down"},
    ).status_code == 404

    client.set_roles(["user"])
    assert client.post(
        f"/api/project-sections/{first['id']}/move",
        json={"direction": "down"},
    ).status_code == 403


def test_views_require_a_kind(client):
    missing = client.post("/api/project-groups", json={"name": "Chips"})
    assert missing.status_code == 422

    invalid = client.post("/api/project-groups", json={"name": "Chips", "kind": "team"})
    assert invalid.status_code == 422

    blank = client.post("/api/project-groups", json={"name": "Chips", "kind": ""})
    assert blank.status_code == 422

    created = client.post(
        "/api/project-groups",
        json={"name": "Chips", "kind": "company", "description": "Silicon"},
    )
    assert created.status_code == 201, created.text
    assert created.json()["kind"] == "company"

    listed = client.get("/api/project-groups")
    assert listed.status_code == 200
    assert listed.json()[0]["kind"] == "company"

    changed = client.patch(
        f"/api/project-groups/{created.json()['id']}",
        json={"kind": "department"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["kind"] == "department"

    cleared = client.patch(
        f"/api/project-groups/{created.json()['id']}",
        json={"kind": ""},
    )
    assert cleared.status_code == 422

    kept = client.patch(
        f"/api/project-groups/{created.json()['id']}",
        json={"description": "Updated"},
    )
    assert kept.status_code == 200, kept.text
    assert kept.json()["kind"] == "department"


def test_views_can_be_assigned_to_a_named_group(client):
    companies = client.post(
        "/api/view-sets",
        json={"name": "  Companies  ", "description": "  Customer programs  "},
    )
    assert companies.status_code == 201, companies.text
    assert companies.json()["name"] == "Companies"
    assert companies.json()["description"] == "Customer programs"
    too_long = client.post("/api/view-sets", json={"name": "Long", "description": "x" * 256})
    assert too_long.status_code == 422
    companies_id = companies.json()["id"]

    duplicate = client.post("/api/view-sets", json={"name": "companies"})
    assert duplicate.status_code == 409

    teams = client.post("/api/view-sets", json={"name": "Team views"})
    assert teams.status_code == 201, teams.text
    teams_id = teams.json()["id"]
    assert [row["name"] for row in client.get("/api/view-sets").json()] == ["Companies", "Team views"]

    altera = client.post("/api/project-groups", json={"name": "Altera", "kind": "workstream", "view_set_id": companies_id})
    assert altera.status_code == 201, altera.text
    assert altera.json()["view_set_id"] == companies_id
    arm = client.post("/api/project-groups", json={"name": "ARM", "kind": "workstream", "view_set_id": companies_id}).json()
    radio = client.post("/api/project-groups", json={"name": "Radio", "kind": "workstream"}).json()
    assert radio["view_set_id"] is None

    missing = client.post("/api/project-groups", json={"name": "Labs", "kind": "workstream", "view_set_id": 9999})
    assert missing.status_code == 404

    moved = client.patch(f"/api/project-groups/{radio['id']}", json={"view_set_id": teams_id})
    assert moved.status_code == 200, moved.text
    assert moved.json()["view_set_id"] == teams_id

    renamed = client.patch(
        f"/api/view-sets/{teams_id}",
        json={"name": "Teams", "description": "Shared\nwork"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Teams"
    assert renamed.json()["description"] == "Shared work"
    cleared = client.patch(f"/api/view-sets/{teams_id}", json={"description": "   "})
    assert cleared.status_code == 200
    assert cleared.json()["description"] is None

    assert client.delete(f"/api/view-sets/{companies_id}").status_code == 204
    kept = client.get("/api/project-groups").json()
    by_name = {row["name"]: row for row in kept}
    assert by_name["Altera"]["view_set_id"] is None
    assert by_name["ARM"]["view_set_id"] is None
    assert by_name["Radio"]["view_set_id"] == teams_id
    assert "Altera" in by_name and "ARM" in by_name

    client.set_roles(["user"])
    assert client.get("/api/view-sets").status_code == 200
    assert client.post("/api/view-sets", json={"name": "Nope"}).status_code == 403
    assert client.patch(f"/api/view-sets/{teams_id}", json={"name": "Other"}).status_code == 403
    assert client.delete(f"/api/view-sets/{teams_id}").status_code == 403


def test_claimed_view_types_assign_every_matching_view(client):
    companies = client.post("/api/view-sets", json={"name": "Companies"}).json()
    teams = client.post("/api/view-sets", json={"name": "Teams"}).json()
    altera = client.post(
        "/api/project-groups",
        json={"name": "Altera", "kind": "workstream", "view_set_id": companies["id"]},
    ).json()
    radio = client.post(
        "/api/project-groups",
        json={"name": "Radio", "kind": "workstream", "view_set_id": teams["id"]},
    ).json()
    labs = client.post(
        "/api/project-groups",
        json={"name": "Labs", "kind": "department", "view_set_id": teams["id"]},
    ).json()
    assert altera["view_set_id"] == companies["id"]
    assert radio["view_set_id"] == teams["id"]
    assert labs["view_set_id"] == teams["id"]

    claimed = client.patch(f"/api/view-sets/{companies['id']}", json={"kinds": ["workstream"]})
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["kinds"] == ["workstream"]
    kept = client.patch(f"/api/view-sets/{companies['id']}", json={"name": "Companies"})
    assert kept.status_code == 200, kept.text
    assert kept.json()["kinds"] == ["workstream"]

    def by_name():
        return {row["name"]: row for row in client.get("/api/project-groups").json()}

    rows = by_name()
    assert rows["Altera"]["view_set_id"] == companies["id"]
    assert rows["Radio"]["view_set_id"] == companies["id"]
    assert rows["Labs"]["view_set_id"] == teams["id"]

    conflict = client.patch(f"/api/view-sets/{teams['id']}", json={"kinds": ["workstream"]})
    assert conflict.status_code == 409
    assert conflict.json()["detail"] == "Workstream views are already assigned to Companies"

    bench = client.post(
        "/api/project-groups",
        json={"name": "Bench", "kind": "workstream", "view_set_id": teams["id"]},
    )
    assert bench.status_code == 201, bench.text
    assert bench.json()["view_set_id"] == companies["id"]

    retyped = client.patch(f"/api/project-groups/{altera['id']}", json={"kind": "department"})
    assert retyped.status_code == 200, retyped.text
    assert retyped.json()["kind"] == "department"
    assert retyped.json()["view_set_id"] is None

    explicit = client.patch(
        f"/api/project-groups/{radio['id']}",
        json={"kind": "company", "view_set_id": teams["id"]},
    )
    assert explicit.status_code == 200, explicit.text
    assert explicit.json()["view_set_id"] == teams["id"]

    released = client.patch(f"/api/view-sets/{companies['id']}", json={"kinds": []})
    assert released.status_code == 200, released.text
    assert released.json()["kinds"] == []
    rows = by_name()
    assert rows["Bench"]["view_set_id"] is None
    assert rows["Radio"]["view_set_id"] == teams["id"]
    assert rows["Labs"]["view_set_id"] == teams["id"]
    assert rows["Altera"]["view_set_id"] is None

    departments = client.patch(
        f"/api/view-sets/{teams['id']}",
        json={"kinds": ["workstream", "department"]},
    )
    assert departments.status_code == 200, departments.text
    assert departments.json()["kinds"] == ["department", "workstream"]
    rows = by_name()
    assert rows["Altera"]["view_set_id"] == teams["id"]
    assert rows["Labs"]["view_set_id"] == teams["id"]
    assert rows["Bench"]["view_set_id"] == teams["id"]
    assert rows["Radio"]["view_set_id"] == teams["id"]

    programs = client.post("/api/view-sets", json={"name": "Programs", "kinds": ["company"]})
    assert programs.status_code == 201, programs.text
    assert programs.json()["kinds"] == ["company"]
    assert by_name()["Radio"]["view_set_id"] == programs.json()["id"]

    duplicate = client.patch(
        f"/api/view-sets/{companies['id']}",
        json={"kinds": ["company", "company"]},
    )
    assert duplicate.status_code == 422
    invalid = client.patch(f"/api/view-sets/{companies['id']}", json={"kinds": ["team"]})
    assert invalid.status_code == 422


def test_project_list_filters_by_view_set(client):
    companies = client.post("/api/view-sets", json={"name": "Companies"}).json()
    teams = client.post("/api/view-sets", json={"name": "Teams"}).json()
    altera = client.post(
        "/api/project-groups",
        json={"name": "Altera", "kind": "workstream", "view_set_id": companies["id"]},
    ).json()
    radio = client.post(
        "/api/project-groups",
        json={"name": "Radio", "kind": "workstream", "view_set_id": teams["id"]},
    ).json()
    create_project(client, name="In group", group_ids=[altera["id"]])
    create_project(client, name="Other group", group_ids=[radio["id"]])
    create_project(client, name="Loose")

    listed = client.get("/api/projects", params={"view_set_id": companies["id"]})
    assert listed.status_code == 200, listed.text
    assert [row["name"] for row in listed.json()] == ["In group"]

    empty = client.post("/api/view-sets", json={"name": "Empty"}).json()
    assert client.get("/api/projects", params={"view_set_id": empty["id"]}).json() == []
    assert client.get("/api/projects", params={"view_set_id": 9999}).status_code == 404

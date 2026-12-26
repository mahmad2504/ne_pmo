from datetime import timedelta

from app.clock import utcnow
from tests.conftest import create_department, create_person


def _add(client, person_id, **body):
    payload = {
        "start_date": "2026-12-24",
        "end_date": "2026-12-26",
        **body,
    }
    response = client.post(f"/api/resources/{person_id}/time-off", json=payload)
    return response


def test_time_off_crud_and_list_order(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])

    empty = client.get(f"/api/resources/{person['id']}/time-off")
    assert empty.status_code == 200
    assert empty.json() == []

    holiday = _add(
        client,
        person["id"],
        start_date="2026-12-25",
        end_date="2026-12-25",
        note="  Christmas  ",
    )
    assert holiday.status_code == 201, holiday.text
    assert holiday.json()["note"] == "Christmas"
    assert "kind" not in holiday.json()
    assert holiday.headers["Location"] == f"/api/resources/{person['id']}/time-off/{holiday.json()['id']}"

    leave = _add(client, person["id"], start_date="2026-12-28", end_date="2026-12-30", note="")
    assert leave.status_code == 201, leave.text
    assert leave.json()["note"] is None

    listed = client.get(f"/api/resources/{person['id']}/time-off")
    assert listed.status_code == 200
    assert [row["start_date"] for row in listed.json()] == ["2026-12-28", "2026-12-25"]

    patched = client.patch(
        f"/api/resources/{person['id']}/time-off/{leave.json()['id']}",
        json={"end_date": "2026-12-31", "note": "Year end"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["end_date"] == "2026-12-31"
    assert patched.json()["note"] == "Year end"

    deleted = client.delete(f"/api/resources/{person['id']}/time-off/{holiday.json()['id']}")
    assert deleted.status_code == 204
    remaining = client.get(f"/api/resources/{person['id']}/time-off").json()
    assert [row["id"] for row in remaining] == [leave.json()["id"]]


def test_time_off_rejects_bad_dates_and_overlap(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    created = _add(client, person["id"], start_date="2026-12-10", end_date="2026-12-12")
    assert created.status_code == 201, created.text

    backwards = _add(client, person["id"], start_date="2026-12-20", end_date="2026-12-18")
    assert backwards.status_code == 422
    assert "End date cannot be before the start date" in backwards.json()["detail"]

    overlap = _add(client, person["id"], start_date="2026-12-12", end_date="2026-12-14")
    assert overlap.status_code == 409
    assert "overlap" in overlap.json()["detail"]

    adjacent = _add(client, person["id"], start_date="2026-12-13", end_date="2026-12-14")
    assert adjacent.status_code == 201, adjacent.text

    bad_patch = client.patch(
        f"/api/resources/{person['id']}/time-off/{created.json()['id']}",
        json={"start_date": "2026-12-14"},
    )
    assert bad_patch.status_code == 422

    overlap_patch = client.patch(
        f"/api/resources/{person['id']}/time-off/{adjacent.json()['id']}",
        json={"start_date": "2026-12-11"},
    )
    assert overlap_patch.status_code == 409


def test_time_off_missing_person_or_entry(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    other = create_person(client, name="Grace", email="grace@example.com", department_id=department["id"])
    created = _add(client, person["id"])
    assert created.status_code == 201, created.text

    assert client.get("/api/resources/9999/time-off").status_code == 404
    assert _add(client, 9999).status_code == 404
    missing = client.patch(
        f"/api/resources/{person['id']}/time-off/9999",
        json={"note": "Nope"},
    )
    assert missing.status_code == 404
    wrong_person = client.delete(f"/api/resources/{other['id']}/time-off/{created.json()['id']}")
    assert wrong_person.status_code == 404


def test_deleting_a_person_removes_time_off(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    created = _add(client, person["id"])
    assert created.status_code == 201, created.text

    assert client.delete(f"/api/resources/{person['id']}").status_code == 204
    assert client.get(f"/api/resources/{person['id']}/time-off").status_code == 404


def test_resigned_person_keeps_time_off(client):
    department = create_department(client)
    person = create_person(client, department_id=department["id"])
    created = _add(client, person["id"], start_date="2026-08-14", end_date="2026-08-14")
    assert created.status_code == 201, created.text

    resigned = client.patch(f"/api/resources/{person['id']}", json={"resigned": True})
    assert resigned.status_code == 200
    listed = client.get(f"/api/resources/{person['id']}/time-off")
    assert listed.status_code == 200
    assert listed.json()[0]["start_date"] == "2026-08-14"

    added = _add(client, person["id"], start_date="2026-09-01", end_date="2026-09-02")
    assert added.status_code == 201, added.text


def test_upcoming_time_off_lists_current_and_next_30_days(client):
    today = utcnow().date()
    department = create_department(client)
    away = create_person(client, name="Ada", email="ada@example.com", department_id=department["id"])
    starting = create_person(client, name="Bea", email="bea@example.com", department_id=department["id"])
    later = create_person(client, name="Cara", email="cara@example.com", department_id=department["id"])
    past = create_person(client, name="Dan", email="dan@example.com", department_id=department["id"])
    resigned = create_person(client, name="Eve", email="eve@example.com", department_id=department["id"])
    same_day = create_person(client, name="Amy", email="amy@example.com", department_id=department["id"])

    current = _add(
        client,
        away["id"],
        start_date=(today - timedelta(days=2)).isoformat(),
        end_date=(today + timedelta(days=1)).isoformat(),
        note="Away now",
    )
    starts_today = _add(
        client,
        starting["id"],
        start_date=today.isoformat(),
        end_date=today.isoformat(),
        note="Starts today",
    )
    in_thirty = _add(
        client,
        later["id"],
        start_date=(today + timedelta(days=30)).isoformat(),
        end_date=(today + timedelta(days=31)).isoformat(),
    )
    in_thirty_one = _add(
        client,
        later["id"],
        start_date=(today + timedelta(days=32)).isoformat(),
        end_date=(today + timedelta(days=33)).isoformat(),
    )
    ended = _add(
        client,
        past["id"],
        start_date=(today - timedelta(days=3)).isoformat(),
        end_date=(today - timedelta(days=1)).isoformat(),
    )
    resigned_away = _add(
        client,
        resigned["id"],
        start_date=today.isoformat(),
        end_date=(today + timedelta(days=2)).isoformat(),
    )
    second_range = _add(
        client,
        away["id"],
        start_date=(today + timedelta(days=10)).isoformat(),
        end_date=(today + timedelta(days=12)).isoformat(),
        note="Later trip",
    )
    same_start = _add(
        client,
        same_day["id"],
        start_date=today.isoformat(),
        end_date=(today + timedelta(days=1)).isoformat(),
    )
    assert current.status_code == 201, current.text
    assert starts_today.status_code == 201, starts_today.text
    assert in_thirty.status_code == 201, in_thirty.text
    assert in_thirty_one.status_code == 201, in_thirty_one.text
    assert ended.status_code == 201, ended.text
    assert resigned_away.status_code == 201, resigned_away.text
    assert second_range.status_code == 201, second_range.text
    assert same_start.status_code == 201, same_start.text
    assert client.patch(f"/api/resources/{resigned['id']}", json={"resigned": True}).status_code == 200

    listed = client.get("/api/time-off/upcoming")
    assert listed.status_code == 200, listed.text
    rows = listed.json()
    assert [row["id"] for row in rows] == [
        current.json()["id"],
        same_start.json()["id"],
        starts_today.json()["id"],
        in_thirty.json()["id"],
    ]
    assert rows[0]["name"] == "Ada"
    assert rows[0]["department"]["name"] == "Engineering"
    assert rows[0]["note"] == "Away now"
    assert rows[1]["name"] == "Amy"
    assert rows[2]["name"] == "Bea"
    assert {row["id"] for row in rows}.isdisjoint(
        {second_range.json()["id"], in_thirty_one.json()["id"], ended.json()["id"], resigned_away.json()["id"]}
    )

    client.set_roles(["user"])
    reader = client.get("/api/time-off/upcoming")
    assert reader.status_code == 200
    assert [row["id"] for row in reader.json()] == [row["id"] for row in rows]

    all_rows = client.get("/api/time-off/upcoming?all=true")
    assert all_rows.status_code == 200, all_rows.text
    assert [row["id"] for row in all_rows.json()] == [
        current.json()["id"],
        same_start.json()["id"],
        starts_today.json()["id"],
        in_thirty.json()["id"],
    ]
    assert {row["id"] for row in all_rows.json()}.isdisjoint(
        {second_range.json()["id"], in_thirty_one.json()["id"], ended.json()["id"], resigned_away.json()["id"]}
    )

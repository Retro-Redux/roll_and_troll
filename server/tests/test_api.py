from fastapi.testclient import TestClient

from derby.app import app, matches

client = TestClient(app)


def test_serves_the_game_page_and_cast() -> None:
    assert client.get("/").status_code == 200
    cast = client.get("/api/cast").json()
    assert sum(racer["set"] == "base" for racer in cast.values()) == 36
    assert sum(racer["set"] == "second" for racer in cast.values()) == 34
    assert len(client.get("/api/wildcards").json()) == 12
    assert all(client.get(f"/assets/racers/{racer_id}.svg").status_code == 200 for racer_id in cast)


def test_new_match_deals_a_hand_and_can_be_left() -> None:
    view = client.post("/api/match", json={"name": "Ada", "opponents": 2}).json()
    assert len(view["players"]) == 3 and view["players"][0]["name"] == "Ada"
    assert len(view["hand"]) == 5
    assert client.post(f"/api/match/{view['id']}/act", json={"type": "roll"}).status_code == 409
    assert client.delete(f"/api/match/{view['id']}").status_code == 200
    assert view["id"] not in matches
    assert client.get(f"/api/match/{view['id']}").status_code == 404


def test_new_match_takes_the_racer_and_track_choices() -> None:
    view = client.post("/api/match", json={"name": "Ada", "opponents": 2, "racers": "second", "tracks": "both"}).json()
    assert view["sets"] == {"racers": "second", "tracks": "both"}
    assert client.post("/api/match", json={"racers": "third"}).status_code == 422
    client.delete(f"/api/match/{view['id']}")


def test_racer_portraits_and_hover_sheets():
    # The second set still uses drawn stand-ins, so only the first set has portraits.
    for racer_id, racer in client.get("/api/cast").json().items():
        if racer["set"] != "base":
            continue
        for suffix, size in (("-idle", (512, 512)), ("", (2048, 1024))):
            response = client.get(f"/assets/racers/{racer_id}{suffix}.webp")
            assert response.status_code == 200
            assert response.headers["content-type"] == "image/webp"
            data = response.content
            assert data[8:12] == b"WEBP"
            if data[12:16] == b"VP8X":  # Extended WebP stores dimensions minus one.
                actual = tuple(int.from_bytes(data[i:i+3], "little") + 1 for i in (24, 27))
            else:
                assert data[12:16] == b"VP8 " and data[23:26] == b"\x9d\x01\x2a"
                actual = tuple(int.from_bytes(data[i:i+2], "little") & 0x3FFF for i in (26, 28))
            assert actual == size, racer_id

"""Modules 04.08 + 04.09 — Transporter & Women Hub gateway tests."""

from app.routers.operations import FEATURES_BY_KEY

AUTH = {"Authorization": "Bearer at-1"}


# ------------------------------------------------------------------ transporter

def test_transporter_overview_kpis(client):
    r = client.get("/api/personas/transporter/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalTransporters"] == 0  # mock users are farmer/broker
    assert k["vehiclesDrivers"] == 5
    assert k["trips30d"] == 2
    assert k["liveTripsNow"] == 0
    assert k["pendingRequests"] == 1
    assert k["tripRevenue30d"] == 9700


def test_bilty_view(client):
    r = client.get("/api/personas/transporter/bilty", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["issued30d"] == 2
    assert body["kpis"]["pendingAck"] == 1  # tb-2 has no POD
    assert body["kpis"]["disputed"] == 0
    assert body["rows"][0]["biltyNo"]  # LR/generated number present


def test_booking_requests_view(client):
    r = client.get("/api/personas/transporter/booking-requests", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"pending": 1, "accepted": 0, "declined": 0, "expired": 0}


def test_load_board_view(client):
    r = client.get("/api/personas/transporter/load-board", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["posted"] == 3
    assert body["kpis"]["matched"] == 1
    assert body["kpis"]["fulfilled"] == 1


def test_live_trips_view(client):
    r = client.get("/api/personas/transporter/live-trips", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["liveNow"] == 0
    assert body["kpis"]["completedToday"] == 1
    assert body["kpis"]["avgTripHours"] == 8.0


def test_trip_pnl_view(client):
    r = client.get("/api/personas/transporter/trip-pnl", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"trips30d": 2, "profitablePct": 50, "totalFreight": 9700, "totalExpense": 9400}
    by_id = {row["id"]: row for row in body["rows"]}
    assert by_id["tp-1"]["profitRupees"] == 700
    assert by_id["tp-2"]["profitRupees"] == -400


def test_vehicles_drivers_tabs(client):
    r = client.get("/api/personas/transporter/vehicles-drivers", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"vehicles": 3, "drivers": 2, "verifiedPairs": 1, "pendingApproval": 1}
    vehicles = body["tabsData"]["vehicles"]["rows"]
    drivers = body["tabsData"]["drivers"]["rows"]
    assert len(vehicles) == 3
    assert len(drivers) == 2
    v1 = next(v for v in vehicles if v["id"] == "veh-1")
    assert v1["_user"] == {"id": "u-2", "name": "Broker Vijay", "phone": "+919888888888", "persona": "transporter"}
    assert v1["permitLabel"] == "State Permit"
    assert v1["pricingLabel"] == "₹35/km"
    assert v1["availableNow"] is True
    assert body["vehicleTypeOptions"] == [{"value": "pickup", "label": "pickup (1)"}, {"value": "truck", "label": "truck (2)"}]

    avail = client.get("/api/personas/transporter/vehicles-drivers?availability=available", headers=AUTH).json()
    assert avail["tabsData"]["vehicles"]["total"] == 1
    assert avail["tabsData"]["vehicles"]["rows"][0]["id"] == "veh-1"
    by_type = client.get("/api/personas/transporter/vehicles-drivers?vehicleType=pickup", headers=AUTH).json()
    assert by_type["tabsData"]["vehicles"]["total"] == 1
    assert by_type["tabsData"]["vehicles"]["rows"][0]["id"] == "veh-2"


def test_connections_view(client):
    r = client.get("/api/personas/transporter/connections", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["total"] == 2


# -------------------------------------------------------------------- women hub

def test_women_hub_overview_kpis(client):
    r = client.get("/api/personas/women-hub/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalWomen"] == 0
    assert k["activeEnterprises"] == 2
    assert k["income30d"] == 800.0
    assert k["gardensActive"] == 2
    assert k["ledgerEntries30d"] == 2


def test_home_enterprise_income_view(client):
    r = client.get("/api/personas/women-hub/home-enterprise-income", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["entries30d"] == 2
    assert body["kpis"]["totalIncome30d"] == 800.0
    assert body["kpis"]["avgPerUser"] == 400
    assert body["kpis"]["topCategory"] == "pickles"


def test_kitchen_garden_planner_view(client):
    r = client.get("/api/personas/women-hub/kitchen-garden-planner", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"planned": 3, "active": 2, "harvestsLogged": 1, "topItem": "Chilli"}


def test_business_management_tabs(client):
    r = client.get("/api/personas/women-hub/business-management", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["ledgersActive"] == 2
    assert body["kpis"]["outstanding"] == 50.0
    assert body["kpis"]["cashPayments30d"] == 50.0
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"pnl", "remaining", "payments"}
    assert tabs["remaining"]["rows"][0]["customer"] == "Asha"


def test_women_hub_date_and_dimension_filters(client):
    # Overview date window
    all_time = client.get("/api/personas/women-hub/overview?range=all", headers=AUTH).json()
    assert all_time["kpis"]["income30d"] == 800.0
    assert all_time["kpis"]["ledgerEntries30d"] == 2
    custom = client.get("/api/personas/women-hub/overview?date_from=2026-11-27&date_to=2026-11-29", headers=AUTH).json()
    assert custom["kpis"]["income30d"] == 500.0
    assert custom["kpis"]["ledgerEntries30d"] == 1
    assert len(custom["recentIncome"]) == 1
    garden_window = client.get("/api/personas/women-hub/overview?date_from=2026-11-19&date_to=2026-11-29", headers=AUTH).json()
    assert [g["id"] for g in garden_window["recentGardens"]] == ["wg-1"]
    today = client.get("/api/personas/women-hub/overview?range=today", headers=AUTH).json()
    assert today["kpis"]["income30d"] == 0.0

    # Income month / category / date range
    inc = client.get("/api/personas/women-hub/home-enterprise-income?category=pickles&month=2026-11", headers=AUTH).json()
    assert inc["total"] == 1
    assert inc["rows"][0]["id"] == "wi-1"
    assert inc["rows"][0]["_user"]["id"] == "u-1"
    assert {o["value"] for o in inc["categoryOptions"]} == {"pickles", "papad"}
    inc_range = client.get("/api/personas/women-hub/home-enterprise-income?date_from=2026-11-26&date_to=2026-11-30", headers=AUTH).json()
    assert [r["id"] for r in inc_range["rows"]] == ["wi-1"]
    assert client.get("/api/personas/women-hub/home-enterprise-income?month=2026-10", headers=AUTH).json()["total"] == 0

    # Gardens item / date range
    gar = client.get("/api/personas/women-hub/kitchen-garden-planner?item=Tomato", headers=AUTH).json()
    assert [r["id"] for r in gar["rows"]] == ["wg-2"]
    gar_range = client.get("/api/personas/women-hub/kitchen-garden-planner?date_from=2026-11-01&date_to=2026-11-30", headers=AUTH).json()
    assert gar_range["total"] == 2
    assert {o["value"] for o in gar_range["itemOptions"]} == {"Chilli", "Tomato"}

    # Ledgers customer / sign / date range across all tabs
    led = client.get("/api/personas/women-hub/business-management?customer=Asha&sign=profit", headers=AUTH).json()
    assert led["total"] == 1
    assert led["tabsData"]["pnl"]["rows"][0]["customer"] == "Asha"
    assert led["tabsData"]["remaining"]["rows"][0]["customer"] == "Asha"
    assert led["tabsData"]["payments"]["rows"][0]["customer"] == "Asha"
    led_range = client.get("/api/personas/women-hub/business-management?date_from=2026-11-27&date_to=2026-11-29", headers=AUTH).json()
    assert led_range["total"] == 1
    assert led_range["tabsData"]["payments"]["total"] == 1
    led_none = client.get("/api/personas/women-hub/business-management?date_from=2026-12-01", headers=AUTH).json()
    assert led_none["total"] == 0
    assert led_none["tabsData"]["payments"]["total"] == 0

    # Directories date range
    biz = client.get("/api/personas/women-hub/businesses?date_from=2026-11-15&date_to=2026-12-05", headers=AUTH).json()
    assert [r["id"] for r in biz["rows"]] == ["wb-2"]
    enq = client.get("/api/personas/women-hub/enquiries?date_from=2026-12-03&date_to=2026-12-03", headers=AUTH).json()
    assert [r["id"] for r in enq["rows"]] == ["enq-2"]


# -------------------------------------------------------------------- registry

def test_ops_registry_has_transporter_and_women_features():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"transporter_vehicles", "transporter_drivers", "transporter_load_board",
            "women_hub_income", "women_hub_gardens", "women_hub_ledgers"} <= keys


def test_vehicle_suspend_sends_reason_header(client):
    r = client.post(
        "/api/operations/transporter_vehicles/suspend",
        json={"targetId": "veh-1", "reason": "insurance expired"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/vehicles/veh-1/suspend" in c[1])
    assert body["reason"] == "insurance expired"
    assert headers.get("x-audit-reason") == "insurance expired"


def test_load_board_moderation(client):
    r = client.post(
        "/api/operations/transporter_load_board/moderate",
        json={"targetId": "load-1", "fields": {"status": "suspended", "reason": "fraud report"}, "reason": "fraud report"},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/load-board/load-1/status" in c[1])
    assert body["status"] == "suspended"


def test_women_income_create_and_garden_update(client):
    r = client.post(
        "/api/operations/women_hub_income/create",
        json={"fields": {"enterpriseName": "Jam Unit", "month": "2026-11", "revenuePaisa": "42000"}},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/women-hub/income" in c[1])
    assert body["revenuePaisa"] == 42000

    r2 = client.post(
        "/api/operations/women_hub_gardens/update",
        json={"targetId": "wg-1", "fields": {"stage": "sprout"}},
    )
    assert r2.status_code == 200
    _m, path2, _h, body2 = next(c for c in client.calls if c[0] == "PUT" and "/women-hub/gardens/wg-1" in c[1])
    assert body2["stage"] == "sprout"


def test_ledger_customer_create(client):
    r = client.post(
        "/api/operations/women_hub_ledgers/create",
        json={"fields": {"name": "Chaya", "businessId": "wb-1"}},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/ledgers/customers" in c[1])
    assert body["name"] == "Chaya"


# ---------------------------------------------------- G18: women hub directory

def test_women_hub_businesses_directory(client):
    r = client.get("/api/personas/women-hub/businesses", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"businesses": 2, "active": 1, "paused": 1, "enquiries": 3}
    assert body["total"] == 2
    row = next(r_ for r_ in body["rows"] if r_["id"] == "wb-1")
    assert row["ownerName"] == "Sunita Deshmukh"
    assert row["enquiryCount"] == 2
    for absent in ("lat", "lng", "photo"):
        assert absent not in row


def test_women_hub_businesses_filters(client):
    r = client.get("/api/personas/women-hub/businesses", params={"status": "paused"}, headers=AUTH)
    assert [r_["id"] for r_ in r.json()["rows"]] == ["wb-2"]
    # KPIs stay overall (computed from the unfiltered wide fetch)
    assert r.json()["kpis"]["businesses"] == 2
    r = client.get("/api/personas/women-hub/businesses", params={"q": "papad"}, headers=AUTH)
    assert [r_["id"] for r_ in r.json()["rows"]] == ["wb-1"]


def test_women_hub_business_detail(client):
    r = client.get("/api/personas/women-hub/businesses/wb-1", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["business"]["enquiryCount"] == 2
    assert body["recentEnquiries"][0]["businessName"] == "Sunita Papad Udyog"


def test_women_hub_business_detail_404_relayed(client):
    """D10: an upstream 404 keeps its status — never becomes a 502."""
    r = client.get("/api/personas/women-hub/businesses/wb-missing", headers=AUTH)
    assert r.status_code == 404
    assert "not found" in r.json()["detail"].lower()


def test_women_hub_enquiries_directory(client):
    r = client.get("/api/personas/women-hub/enquiries", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["enquiries"] == 2
    assert body["kpis"]["pending"] == 1
    assert body["kpis"]["responded"] == 1
    assert body["kpis"]["responded30d"] == 1
    row = next(r_ for r_ in body["rows"] if r_["id"] == "enq-1")
    assert row["businessName"] == "Sunita Papad Udyog"
    assert row["fromName"] == "Ram Patil"


def test_women_hub_enquiries_filters(client):
    r = client.get("/api/personas/women-hub/enquiries", params={"status": "responded"}, headers=AUTH)
    assert [r_["id"] for r_ in r.json()["rows"]] == ["enq-2"]
    r = client.get("/api/personas/women-hub/enquiries", params={"businessId": "wb-1"}, headers=AUTH)
    assert [r_["id"] for r_ in r.json()["rows"]] == ["enq-1"]


def test_women_hub_directory_requires_auth(client):
    for path in ("/api/personas/women-hub/businesses", "/api/personas/women-hub/enquiries"):
        assert client.get(path).status_code == 401

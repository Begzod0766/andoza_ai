from app.services.ai_concept_lighting import lighting_brief, refine_lighting


def test_requested_lighting_in_empty_plan():
    prompt = "Shiftda iliq yorug‘lik va bitta torsher"
    for kind, fixture in [("safe", "ceiling"), ("bold", "track"), ("unexpected", "pendant")]:
        plan = {}
        refine_lighting(plan, kind, prompt, "mehmonxona")
        assert plan["lights"] == [
            {"type": fixture, "zone": "center", "colorK": 3000},
            {"type": "floor_lamp", "zone": "center", "colorK": 3000},
        ]
        assert "floor lamp beside the sofa" in lighting_brief(kind, prompt, "mehmonxona")


def test_preserve_explicit_light_and_exclude_unwanted_lamp():
    plan = {"lights": [{"type": "pendant", "zone": "center"}, {"type": "floor_lamp", "zone": "left"}]}
    refine_lighting(plan, "bold", "2700K pendant without a floor lamp", "mehmonxona")
    assert plan["lights"] == [{"type": "pendant", "zone": "center", "colorK": 2700}]

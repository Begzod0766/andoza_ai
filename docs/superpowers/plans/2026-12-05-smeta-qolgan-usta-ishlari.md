# Smeta: qolgan usta ishlari — Implementation Plan

> **For agentic workers:** Har bo'lak (A, B, C) alohida sub-sessiyada bajariladi. Sub-sessiya o'z bo'lagini superpowers:executing-plans bilan, vazifalar bo'yicha, TDD tartibida bajaradi. Qadamlar `- [ ]` bilan belgilanadi.

**Goal:** Smetada qolgan usta haqqi qatorlarini qo'shish. A va B studio allaqachon biladigan ishlardan avtomatik hisoblanadi. C uchun studio'da yangi «Demontaj» bosqichi va Pol bosqichida styajka tanlovi qilinadi.

**Architecture:** PR #494 dagi `_finish_work_line(label, qty, unit, norm_key, category, *, is_approximate=False, warning=None) -> ComputedLine | None` (backend/app/services/smeta.py) qayta ishlatiladi. Uning `norm_key` i `finish_work` fayliga bog'langan, shuning uchun A va C unga yangi kalitli `file` parametrini qo'shadi (Task A1). Har narx norma JSON faylida turadi, `norm_overrides.FILES` va `norm_catalog.CATALOG` orqali admin panelda tahrirlanadi. Tarjima `smeta_text.py`, `smetaLineText.ts`, `frontend/src/i18n/locales/{uz,ru,en}.json` va qayta yaratiladigan `smeta_locale.json` orqali qilinadi.

**Tech Stack:** FastAPI/Python 3.11 (pytest), React/TS (vitest), i18next.

**Spec:** `docs/superpowers/specs/2026-12-05-smeta-qolgan-usta-ishlari-design.md`

## Global Constraints

- Har bo'lak PR #494 tarmog'i `claude/smeta-labor-lines-27eb0a` dan o'z worktree'sida boshlanadi. PR bazasi shu tarmoq. PR ochiladi, **merge qilinmaydi**.
- Faqat nomi aniq fayllar stage qilinadi. `docs/partners/*` va `docs/handoff/*` hech qachon commit qilinmaydi.
- Commit oxiri: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. PR tavsifi oxiri: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Pullik AI yoki render chaqiruvlari ishlatilmaydi, prod ma'lumotlari o'zgartirilmaydi.
- Ish qatori yorlig'i `"Ish: ..."` bilan boshlanadi. Formula: `"{qty:.2f} m² × {narx} so'm"` (bo'sh joy bilan ajratilgan minglik), metr uchun `m`, dona uchun `dona`.
- Har yangi narx JSON'da `_source_<nom>` izohi bilan yoziladi (manba yoki «taxminiy»).
- `category` material qatorinikiga teng bo'ladi. Yangi kategoriya bo'lsa, `backend/app/services/smeta_groups.py` va `frontend/src/lib/smetaGroups.ts` ikkalasiga qo'shiladi.
- Locale kalitlari `smeta.line` ichiga, bo'lakning o'z joyiga qo'shiladi (A: `work_el_panel` dan keyin, B: `work_board_ceiling` dan keyin, C: `work_parquet` dan keyin). Keyin `smeta_locale.json` qayta yaratiladi: `cd backend && python -m app.services.smeta_text ../frontend/src/i18n/locales`.
- Test muhiti: `uv venv` + `pip install -r requirements.txt -r requirements-test.txt`. To'liq `pytest tests -q` taxminan 4 daqiqa oladi, fonda ishga tushiriladi. Frontend uchun asosiy repo'dagi `node_modules` ga symlink qilinadi (commit qilinmaydi), node `~/.local/node/bin` da.
- Kategoriya bo'yicha qatorlarni sanaydigan eski material testlari `no_finish_work` fixture'dan foydalanadi (backend/tests/conftest.py). Yangi qator eski testni buzsa, test ish qatorlarini filtrlaydi (`not ln.label.startswith("Ish:")`) yoki shu fixture bilan ishlaydi. Assertion'lar o'chirilmaydi.

## Review Focus

1. **Ikki xona orasidagi eshik** (`sharedOpenings`, frontend/src/lib/sharedOpenings.ts) ikkala xonaning geometriyasida turadi. O'rnatish ishi ikki marta hisoblanmasligi kerak. Test B2 da.
2. **Eshiksiz o'tish** (`bare: true` element) uchun eshik o'rnatish ishi chiqmaydi. Test B2 da.
3. **Torsher** (`floor_lamp`) o'rnatilmaydi, u rozetkaga ulanadi. Uning ish qatori chiqmaydi. Test A2 da.
4. **Demontaj tanlangan, lekin keyin «yo'q» ga qaytarilgan devor:** `designState.demolition.walls` da kalit qolmaydi va qator chiqmaydi. Test C2 (frontend) va C1 (backend) da.
5. **Bir devorning o'zi «ALL» va alohida kalit bilan tanlangan:** alohida kalit ustun turadi, maydon ikki marta qo'shilmaydi. Test C1 da.

---

## A. Elektr (sub-sessiya 1)

### Task A1: Norma faylini tanlash imkoniyati va shtroba bilan kabel ishi

**Files:**
- Modify: `backend/app/services/smeta.py` (`_finish_work_line`, `_electrical_line`, `compute_estimate`)
- Modify: `backend/app/data/bathroom_extras_norms.json` (`electrics` ichiga)
- Modify: `backend/app/services/norm_catalog.py` (`bathroom_extras`, `ELEC` guruhi)
- Test: `backend/tests/test_smeta_electrical_work.py` (yangi)

**Interfaces:**
- Produces: `_finish_work_line(..., *, file: str = "finish_work", ...)`. Narx `norm_overrides.merged(file)` dan nuqtali yo'l bilan olinadi: `norm_key` = `"electrics.work_chase_m_uzs"` kabi. C ham shundan foydalanadi.
- Yangi kalitlar: `electrics.work_chase_m_uzs = 15000`, `electrics.work_cable_m_uzs = 5000`.

- [ ] **Step 1: Failing test.** `test_cable_metres_bring_the_chase_and_laying_work`: kabel qatori bor xonada «Ish: shtroba (elektr kabeli)» va «Ish: kabel yotqizish» qatorlari chiqadi. Ikkalasida ham `category == "elektr"`, `unit == "m"`, `qty` kabel qatorining `qty` siga teng, narx 15000 va 5000. `test_no_cable_line_no_cable_work`: kabel qatori bo'lmasa, ish ham yo'q.
- [ ] **Step 2:** `pytest tests/test_smeta_electrical_work.py -q` → FAIL.
- [ ] **Step 3:** `file` parametrini qo'sh (default `"finish_work"`, nuqtali yo'lni bosib o'tish). `compute_estimate` da `elec_line` qo'shilgandan keyin uning `qty` si bilan ikki ish qatori qo'shiladi. Kabel o'lchangan rejadan bo'lsa ham, taxmin bo'lsa ham `is_approximate` kabel qatorinikiga teng bo'ladi.
- [ ] **Step 4:** test PASS. `tests/test_norm_overrides.py` ham PASS (yangi raqamlar katalogda).
- [ ] **Step 5:** commit.

### Task A2: Chiroq va LED lenta o'rnatish

**Files:** `smeta.py` (`_light_lines`, `_ceiling_construction_lines`), `bathroom_extras_norms.json`, `norm_catalog.py`, test o'sha faylda.

**Interfaces:**
- Kalitlar: `electrics.work_light_hanging_uzs = 100000` (`pendant`, `chandelier`, `track`, `led_track`), `electrics.work_light_ceiling_uzs = 60000` (`ceiling`, `led_panel`, `led_linear`, `bra`, `bath`), `electrics.work_light_spot_uzs = 30000` (`downlight`, `spotlight`, `ies`), `electrics.work_led_strip_m_uzs = 15000`.
- Qator nomlari: «Ish: qandil yoki osma chiroq o'rnatish», «Ish: shift chirog'ini o'rnatish», «Ish: spot chiroq o'rnatish», «Ish: LED lenta o'rnatish». Har guruh bitta qator, soni guruhdagi barcha turlarning yig'indisi.

- [ ] **Step 1: Failing tests.**
  - `test_lights_are_hung_by_group`: 2 ta `chandelier`, 1 ta `pendant` va 4 ta `spotlight` → osma chiroq qatori `qty == 3`, spot qatori `qty == 4`, ikkalasi `category == "chiroq"`.
  - `test_a_floor_lamp_is_not_installed`: faqat `floor_lamp` bo'lsa, chiroq ish qatori yo'q.
  - `test_led_strip_work_follows_the_strip_metres`: lenta ishi `qty` lenta qatorining `qty` siga teng, `category == "shift"`.
  - `test_light_points_are_not_paid_twice`: chiroqlar «Ish: elektr nuqtalarini o'rnatish» soniga qo'shilmasligini tekshiradi. Avval `_electrical_device_lines` nimani sanashini o'qib, assertion'ni shunga yoz.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** guruhlash xaritasi `_LIGHT_WORK_GROUP: dict[str, str]` smeta.py da. Noma'lum tur `ceiling` guruhiga tushadi.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit.

### Task A3: Tarjima va PR

- [ ] **Step 1:** 6 ta yangi yorliq `smeta_text.py` va `smetaLineText.ts` dagi `"Ish: ..."` xaritasiga qo'shiladi (kalitlar: `work_chase_el`, `work_cable`, `work_light_hanging`, `work_light_ceiling`, `work_light_spot`, `work_led_strip`). ru/en matnlar 3 ta locale fayliga yoziladi, keyin `smeta_locale.json` qayta yaratiladi.
- [ ] **Step 2:** `test_every_new_electrical_work_label_is_translated` (ru, en, parametrize): `localize_label(label, lang) != label`. vitest: `npx vitest run src/lib/__tests__/smetaLineText.test.ts src/i18n` PASS.
- [ ] **Step 3:** to'liq pytest PASS. Commit, push, PR (baza `claude/smeta-labor-lines-27eb0a`). PR tavsifida narxlar jadvali va namuna xona jami summasi (oldin va keyin) bo'ladi.

---

## B. Galtel, eshik, deraza, mebel (sub-sessiya 2)

### Task B1: Galtel o'rnatish

**Files:** `smeta.py` (`compute_estimate` da galtel qo'shilgan joy), `finish_work_norms.json`, `norm_catalog.py` (`finish_work`), test: `backend/tests/test_smeta_install_work.py` (yangi).

**Interfaces:** kalit `work_galtel_m_uzs = 25000`. Qator «Ish: galtel o'rnatish», `unit="m"`, `qty = room.perimeter` (galtel butun perimetr bo'ylab ketadi, `_galtel_line` docstring'iga qarang), `category="shift"`.

- [ ] Steps 1–5: `test_a_cornice_brings_its_fitting_work` (qty == perimetr, narx 25000), `test_no_cornice_no_work`. FAIL → implement → PASS → commit.

### Task B2: Eshik va deraza o'rnatish

**Interfaces:**
- Kalitlar: `work_door_uzs = 500000` (dona), `work_window_m2_uzs = 150000` (m², taxminiy).
- Qatorlar: «Ish: eshik o'rnatish» (`unit="dona"`, `category="boshqa"`), «Ish: deraza o'rnatish» (`unit="m²"`, `category="boshqa"`, `is_approximate=True`).
- Element turlari: `type == "eshik"` va `not bare` → eshik. `type in ("deraza", "balkon")` → deraza maydoniga qo'shiladi (`_to_metres(width) * _to_metres(height)`).
- Kategoriya `boshqa` qilib olindi, chunki eshik-deraza na devor pardozi, na pol. Yangi guruh ochish (YAGNI) shart emas. Bajaruvchi boshqasini tanlasa, PR'da asosini yozadi.

- [ ] **Step 1: Failing tests.**
  - `test_doors_and_windows_are_installed`: 2 ta eshik va 1,2×1,5 deraza → eshik `qty == 2`, deraza `qty == 1.8`.
  - `test_a_bare_doorway_has_no_door_to_fit`.
  - `test_a_door_shared_with_the_next_room_is_fitted_once`: avval sharedOpenings qanday saqlanishini o'qib (frontend/src/lib/sharedOpenings.ts, backend'dagi geometriya), qo'shni xona bilan umumiy eshik faqat bitta xona smetasida hisoblanishi uchun qoida tanla va testga yoz. Qoida PR tavsifida bo'lishi shart.
- [ ] **Step 2–5:** FAIL → implement (`_install_work_lines(room) -> list[ComputedLine]`) → PASS → commit.

### Task B3: Mebel va oshxona garniturasini yig'ish

**Interfaces:**
- Kalitlar: `work_furniture_assembly_uzs = 150000` (dona, taxminiy), `work_kitchen_set_m_uzs = 250000` (pog. m, taxminiy).
- Qatorlar: «Ish: mebel yig'ish» (`unit="dona"`, `category="jihoz"`, `is_approximate=True`) va «Ish: oshxona garniturasini yig'ish» (`unit="m"`, `category="jihoz"`, `is_approximate=True`, `qty` `_kitchen_set_line` dagi metrlar yig'indisi).
- Yig'iladigan mebel: `_furniture_lines` dagi buyumlar ichidan faqat korpus mebel. Ro'yxatni `ASSEMBLED_FURNITURE_KINDS: frozenset[str]` smeta.py da ochiq yoz. Katalogdagi furniture turi yoki id prefiksidan aniqlanadi; bajaruvchi buyum turlarini o'qib tanlaydi. Santexnika, texnika, dekor, chiroq, yumshoq mebel (divan) kirmaydi.

- [ ] Steps 1–5:
  - `test_cabinet_furniture_is_assembled` (shkaf + komod → `qty == 2`);
  - `test_a_sofa_and_a_fridge_are_not_assembled`;
  - `test_a_kitchen_set_is_assembled_by_the_metre`;
  - `test_furniture_toggle_still_drops_the_assembly` (frontend vitest: `includeFurniture=false` bo'lganda «jihoz» guruhi, demak yig'ish ishi ham jami summadan chiqadi; mavjud SmetaPage testlariga qo'shiladi).

### Task B4: Tarjima va PR

Kalitlar: `work_galtel`, `work_door`, `work_window`, `work_furniture_assembly`, `work_kitchen_set`. Qolgani A3 kabi.

---

## C. Studio'da «Demontaj» bosqichi va Pol'da styajka (sub-sessiya 3, A yoki B tugagach)

### Task C1: Backend — demontaj, styajka, chiqindi qatorlari

**Files:**
- Create: `backend/app/data/extra_works_norms.json`
- Modify: `backend/app/services/norm_overrides.py` (`FILES["extra_works"]`)
- Modify: `backend/app/services/norm_catalog.py` (guruh `"Demontaj, styajka va chiqindi"`)
- Modify: `backend/app/services/smeta.py` (`_extra_work_lines(room, catalog) -> list[ComputedLine]`, `compute_estimate` da devor tayyorlashdan oldin chaqiriladi)
- Modify: `backend/app/services/smeta_groups.py` va `frontend/src/lib/smetaGroups.ts`: `demontaj → tayyorlash`, `styajka → pol`, `chiqindi → boshqa`
- Test: `backend/tests/test_smeta_extra_works.py`

**Interfaces:**
- O'qiladi: `designState.demolition = {"walls": {"<wallId>|ALL": "paint_wallpaper"|"tile"}, "floor": "board"|"tile"}`, `designState.screed = {"thicknessMm": int}`.
- Kalitlar va narxlar:

  | Kalit | Narx | Qator | Birlik |
  |---|---|---|---|
  | `work_strip_wall_finish_m2_uzs` | 15000 | «Ish: devordan eski oboy yoki bo'yoqni olib tashlash» | m² |
  | `work_strip_wall_tile_m2_uzs` | 30000 | «Ish: devordan eski plitkani sökish» | m² |
  | `work_strip_floor_board_m2_uzs` | 25000 | «Ish: poldan eski laminat yoki linoleumni olib tashlash» | m² |
  | `work_strip_floor_tile_m2_uzs` | 30000 | «Ish: poldan eski plitkani sökish» | m² |
  | `work_screed_m2_uzs` | 40000 | «Ish: styajka quyish» | m² |
  | `screed_bag_kg`, `screed_bag_uzs`, `screed_kg_m2_per_cm` | bajaruvchi, manba bilan | «Styajka aralashmasi» (material, `catalog.get("styajka")` yoki norma, taxminiy) | qop |
  | `work_debris_m2_uzs` | 15000 | «Qurilish chiqindisini olib chiqish» | m² pol |

- Devor maydoni: tanlangan devorlarning sof maydoni (uzunlik × balandlik − teshiklar, `_wallpaper_wall_m2` dagi kabi). Alohida kalit «ALL» dan ustun turadi.
- Chiqindi: demontajdan kamida bitta narsa tanlansa chiqadi, miqdori pol maydoni.

- [ ] **Step 1: Failing tests.**
  - `test_nothing_chosen_nothing_listed`;
  - `test_wall_tile_strip_by_the_chosen_walls_net_area` (bitta devor, eshigi bilan);
  - `test_a_wall_key_overrides_all` (ALL = paint_wallpaper, A = tile → A plitka maydonida, qolgan uch devor oboy maydonida);
  - `test_floor_strip_and_screed_by_floor_area`;
  - `test_screed_material_from_the_shop_or_the_norm` (taxminiy);
  - `test_debris_only_with_demolition`;
  - `test_an_admin_override_reprices_demolition`;
  - `test_shown_whatever_the_stage` (`current_state="tayyor"` da ham chiqadi).
- [ ] **Step 2–5:** FAIL → implement → PASS (`test_norm_overrides.py` ham) → commit.

### Task C2: Studio — «Demontaj» bosqichi

**Files:**
- Modify: `frontend/src/lib/phases.ts` (`RENO_STAGES` boshiga `{ key: 'demontaj', labelKey: 'studio.lib.stage.demontaj' }`, `PhaseKey` turiga)
- Create: `frontend/src/components/studio/design-panel/DemontajSection.tsx` (+ test)
- Modify: `frontend/src/components/studio/DesignPanel.tsx`
- Bosqich ro'yxatini ishlatadiganlarga ikon va matn: `MobileStagePicker.tsx` `STAGE_ICONS`, `PhoneMenuRows`, `TapHint`, `StudioTour`. Kompilyator ko'rsatgan joylar ham.
- Locale: `studio.lib.stage.demontaj`, `studio.dp.demontaj_*` (uz/ru/en)

**Interfaces:**
- Store: `designState.demolition` (Task C1 shakli). Studio'ning o'z designState saqlash yo'li orqali yoziladi (`SuvoqSection` `designState.plaster` ni qanday yozsa, shunday).
- `newRoomStudioPath` yangi xonani hali ham birinchi ish bosqichida ochadimi (Quvurlar yoki Suvoq)? Taklif: Demontaj ixtiyoriy, yangi xona Quvurlar/Suvoq da ochiladi. `newRoomStudioPath` testlari shuni tekshiradi.

- [ ] **Step 1: Failing tests (vitest).**
  - `DemontajSection` har devor uchun tanlov ko'rsatadi, tanlov `designState.demolition.walls[wallId]` ga yoziladi;
  - «yo'q» tanlansa kalit o'chadi (Review Focus 4);
  - pol tanlovi `floor` ga yoziladi;
  - `phases.test`: `RENO_STAGES[0].key === 'demontaj'`, yangi xona yo'li o'zgarmaydi.
- [ ] **Step 2–5:** FAIL → implement → PASS → `tsc -b` toza (keyin `vite.config.js/.d.ts` va `tsbuildinfo` artefaktlarini o'chir) → commit.

### Task C3: Pol bosqichida styajka

**Files:** `frontend/src/components/studio/design-panel/FloorSection.tsx` (+ test), locale.

**Interfaces:** `designState.screed = { thicknessMm }`. Katakcha «Styajka kerak», qalinlik 3–10 sm (default 5). O'chirilsa `screed: null`.

- [ ] Steps 1–5: FloorSection testi (yoqish yozadi, o'chirish `null` qiladi, qalinlik chegaralari) → implement → PASS → commit.

### Task C4: Tarjima, mobil tekshiruvi va PR

- [ ] Smeta qatorlari tarjimasi A3 kabi. Kalitlar: `work_strip_wall_finish`, `work_strip_wall_tile`, `work_strip_floor_board`, `work_strip_floor_tile`, `work_screed`, `screed_mix`, `debris`.
- [ ] Mobil ilova bosqich ro'yxatini qanday olishini tekshir (WebView yoki native). Native bo'lsa, PR'da «mobilga alohida ish kerak» deb yoz va mobil sessiyaga topshiriq uchun qisqa matn qoldir. O'zing o'zgartirma.
- [ ] Studio'ni brauzerda ochib tekshir (`preview_start`, prod'ga yozuvchi proxy ishlatma): Demontaj bosqichida devor tanlash smetada qatorni chiqaradi. Skrinshot PR'ga qo'shiladi.
- [ ] To'liq pytest va tegishli vitest PASS. PR (baza `claude/smeta-labor-lines-27eb0a`, yoki u merge bo'lgan bo'lsa `master`).

---

## Ketma-ketlik va merge

1. A va B bir vaqtda (2 sub-sessiya). Biri tugagach C boshlanadi.
2. Merge (faqat egasi): #494 → A → B → C. Har merge'dan keyin keyingi PR master'ga retarget qilinadi va CI ishga tushishi uchun yopib qayta ochiladi.
3. Ikkinchi va uchinchi PR merge'dan oldin oldingisi bilan rebase qilinadi (locale va katalog ziddiyatlari kichik bo'ladi).

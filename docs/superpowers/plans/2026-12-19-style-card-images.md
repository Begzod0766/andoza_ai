# Tayyor uslub kartalariga rasm — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI dizayn panelidagi 9 ta «Tayyor uslub» kartasida o'sha presetga mos statik interyer rasmi, rasm bo'lmasa hozirgi swatch.

**Architecture:** Bir martalik skript (`backend/scripts/preset_images.py`) preset JSON'idan prompt quradi va prod api imijidagi `app.services.image_gen.generate_image` (gpt-image-2) bilan rasm chizadi. Rasmlar `frontend/public/presets/<id>.webp` (800×600) bo'lib repo'ga qo'shiladi. `PresetCards` 2 ustun, 4:3 rasm swatch ustida, xatoda rasm olib tashlanadi.

**Tech Stack:** React/TS/Vite, vitest + testing-library, Python 3 + pytest, Pillow.

**Spec:** `docs/superpowers/specs/2026-12-19-style-card-images-design.md`

## Global Constraints
- Pullik rasm chaqiruvlari jami ≤ 20 ta; kalit kiritilmaydi va chop etilmaydi.
- Prod: alohida `docker compose ... run --rm --no-deps`, ishlayotgan konteynerlar qayta yaratilmaydi, prune yo'q, DB'ga yozilmaydi.
- Rasm: webp, ~800×600, har biri ≲ 80 KB, `frontend/public/presets/<preset id>.webp`.
- Rasm preset va'da qilmagan narsani ko'rsatmaydi (kamin, boshqa rang).
- Matnlar uz/ru/en; telefon 375×812, 2 ustun.
- PR #596 «✨ AI bilan 3 variant» o'zgarmaydi.

## Review Focus
- Rasm 404/buzilgan → karta swatch bilan ishlashda davom etadi (test: `error` hodisasi → `img` yo'q, `room` bor).
- Uzun nom/tavsif 375 px da 2 ustunga sig'adi (truncate / line-clamp-1) — skrinshot bilan.
- `disabled` holatda rasm ham xira, bosilmaydi — mavjud test qoladi.
- Yangi preset qo'shilsa rasmi bo'lmasa ham swatch fallback ishlaydi (rasm yo'li id'dan, xato → fallback).
- Prompt rangsiz devor (oboy) presetlarida ham asos va naqsh rangini aytadi (pytest: milliy/klassik).

---

### Task 1: Prompt quruvchi va yaratish skripti

**Files:**
- Create: `backend/scripts/preset_images.py`
- Test: `backend/tests/test_preset_images_prompt.py`

**Interfaces:**
- Produces: `preset_prompt(preset: dict) -> str`; CLI `python - --presets FILE --out DIR [--only id,id] [--quality high] [--dry-run]` (stdin orqali ham ishlaydi; faqat `app.services.image_gen` ga tayanadi).

- [ ] Test: har 9 preset uchun prompt devor hex rangini (`walls.main.color` yoki oboy `base_color` + `accent_color`), aksent rangini, pol turi/naqshi (herringbone → "herringbone"), chiroq turlarini va mebel turlarini o'z ichiga oladi; hammasida "no fireplace" va `NO_TEXT` mazmuni bor; `tile`/`concrete` pollarda ham pol tasviri bor.
- [ ] pytest → FAIL (modul yo'q).
- [ ] `preset_prompt` va CLI'ni yozish (fayl `importlib` bilan testda yuklanadi).
- [ ] pytest → PASS; commit.

### Task 2: Karta rasmi va fallback

**Files:**
- Modify: `frontend/src/lib/presetSwatch.ts` (`presetImageUrl(id: string): string` → `` `${import.meta.env.BASE_URL}presets/${id}.webp` ``)
- Modify: `frontend/src/components/studio/PresetCards.tsx`
- Modify: `frontend/src/i18n/locales/{uz,ru,en}.json` (`studio.lib.preset.<id>.short`, ≤ ~30 belgi)
- Test: `frontend/src/components/studio/__tests__/PresetCards.test.tsx`

- [ ] Testlar: har kartada `img[data-part="photo"]` `src` `/presets/<id>.webp` bilan tugaydi, `loading="lazy"`, `alt=""`; `fireEvent.error(img)` → img yo'qoladi, `[data-part="room"]` qoladi; har kartada qisqa tavsif matni (`t(short)`); grid `grid-cols-2`.
- [ ] vitest → FAIL.
- [ ] Amalga oshirish: room div `aspect-[4/3]`, img `absolute inset-0 h-full w-full object-cover`, xato holati `useState<Set<string>>`.
- [ ] vitest + `tsc -b` → PASS (keyin vite.config.js/.d.ts + tsbuildinfo ni `git checkout`); commit.

### Task 3: Rasmlarni yaratish va qo'shish
- [ ] Lokal `--dry-run` bilan promptlarni ko'rib chiqish.
- [ ] Prod'da joriy api `IMAGE_TAG` ni olish; skript + JSON ni `/tmp/preset-img/` ga scp; `run --rm --no-deps -v /tmp/preset-img:/work api python - ...` (9 chaqiruv, quality high).
- [ ] scp bilan olish; har rasmni presetga solishtirish; mos kelmaganini promptni tuzatib qayta (jami ≤ 20).
- [ ] Pillow: markazdan 4:3 kesish → 800×600 → webp (≲ 80 KB); `frontend/public/presets/`; commit.

### Task 4: Tekshirish va PR
- [ ] Lokal Studio 375×812 skrinshot (9 karta), rasm yo'li buzilgan holat skrinshoti; notes papkasiga.
- [ ] Butun frontend vitest, lint, backend pytest; PR; CI yashil; merge yo'q.

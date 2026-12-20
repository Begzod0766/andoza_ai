# E2E testlar (Playwright)

Asosiy oqimlar haqiqiy brauzerda: kirish, xona ochish va saqlash, Studio'da material qo'yish,
smeta, savat va buyurtma. Har biri ikki ko'rinishda: `desktop` (1280×800) va `phone` (375×812).

- Ilova: `vite build` + `vite preview` (127.0.0.1:4317).
- API: `mockApi.ts` dagi xotiradagi backend. Har bir `/api/v1/` so'rovni u javob beradi, prod'ga ham, pullik AI'ga ham so'rov ketmaydi.
  `VITE_API_URL` hech kim tinglamaydigan lokal manzilga qaratilgan. Tashqi API hostiga so'rov ketsa, test yiqiladi (`fixtures.ts`).
- Mock javoblari master'dagi API shakllariga mos. PR'lardagi qo'shimcha maydonlar testlarni buzmaydi.

```bash
cd frontend
npx playwright install chromium   # bir marta
npm run test:e2e                  # build + serve + hammasi
npx playwright test --project=phone e2e/studio-material.spec.ts
```

CI: `.github/workflows/e2e.yml`. Bu alohida va majburiy emas, branch protection'da yo'q, deploy'ni ushlab turmaydi.

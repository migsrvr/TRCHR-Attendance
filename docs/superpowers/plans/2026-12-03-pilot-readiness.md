# Implementation Plan: Pilot Readiness Fixes

Spec: [2026-12-03-vercel-readiness-design.md](../specs/2026-12-03-vercel-readiness-design.md)

Branch `pilot-readiness` off `production`. One commit per slice. For every behaviour: write the failing test, see it fail, implement, see it pass. After each slice: `npm run typecheck && npm test`.

- [x] Slice 1: production safety (mock lock, photo retention, `prisma:deploy`, Python leftovers)
- [x] Slice 2: scanning
- [x] Slice 3: accounts, sign-in, privacy
- [ ] Slice 4: corrections
- [ ] Slice 5: offices and page guards
- [ ] Slice 6: reports and audit log
- [ ] Slice 7: missing tests
- [ ] Slice 8: docs
- [ ] Final: typecheck, lint, test, test:e2e, build, audit, integration suite (needs `TEST_DATABASE_URL`)

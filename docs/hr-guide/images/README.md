# HR guide screenshots

Every PNG in this folder is generated automatically in **sample-data mode** (`USE_MOCK_APIS=1`, with no database connection) by [`scripts/capture-hr-guide.mjs`](../../../scripts/capture-hr-guide.mjs).

## Regenerating screenshots

From the repository root:

```bash
npm run docs:screenshots
```

To regenerate only a subset (by filename prefix):

```bash
HR_GUIDE_ONLY=overview-,reports- npm run docs:screenshots
```

## Privacy and safety checks

- The script strips database, secret, and SMTP environment variables before starting the local sample server and refuses to run if the app does not report sample-data mode.
- All intern, staff, and email values are made-up fixtures; any remaining company-like emails are swapped to `@example.com` in the browser before capture, and the script aborts if any company email address is detected on the page.
- Real office coordinates, real staff details, and real scan photos are never captured.

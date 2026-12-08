# BriefReady frontend

A React + TypeScript frontend prototype for BriefReady. The visual direction borrows motion ideas from the supplied Zoomies reference (cursor-responsive depth, floating layers, scroll reveals and elastic hover responses) while using BriefReady's own palette, product language and workflow.

## Scope

- Frontend only. No API server, database, authentication or AI processing is included.
- The workspace is a local interactive demonstration with clearly labelled sample content.
- Editing the brief, filtering findings, adding questions, marking questions answered, moving scope items between phases, and exporting a sample brief happen in the browser only.
- No client text is sent to a server.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173).

## Build

```bash
npm run build
npm run preview
```

## Project structure

```text
briefready-frontend/
  index.html
  package.json
  vite.config.ts
  tsconfig.json
  tsconfig.app.json
  tsconfig.node.json
  src/
    App.tsx
    main.tsx
    styles.css
  public/
    favicon.svg
```

## Connecting a backend later

This prototype deliberately has no backend connection. When integrating it into the existing application, replace the local sample data and demo actions with the existing API hooks/services without changing the evidence-status rules or treating suggestions as confirmed facts.

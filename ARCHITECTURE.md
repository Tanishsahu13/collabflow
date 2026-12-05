# CollabFlow: Product Vision, Design & Architecture

**Author: Rahil Sahu** — Idea, Product Design & System Architecture
**Development: Tanish Sahu**

This document records the thinking behind CollabFlow: what it is for, the design
principles it follows, and the architecture chosen to deliver it. The
implementation details live in the codebase and the README; this is the design
layer above them.

## The idea

Most task managers fail at the same point: recording something takes too long,
so people stop recording. CollabFlow is built around one product decision:

> **Recording an activity should take 3-5 seconds.**

Everything else in the design serves that decision. If a feature slows down
logging, it loses. If it makes the history of finished work more useful, it
stays.

## Product design principles

1. **Capture first, organise later.** The title is the only mandatory field.
   Date auto-fills, status defaults to Pending, and "Save & Add Another"
   supports rapid-fire logging of a whole day's work in one sitting.
2. **Completed work is never deleted.** Finished tasks move into a searchable
   Activity History. The product is a work log, not just a to-do list: the
   value compounds as the history grows.
3. **Projects are containers, not bureaucracy.** A project is just a named
   bucket with counts and a completion percentage. No workflows, no mandatory
   fields, no setup ceremony.
4. **Three views, one dataset.** List, Kanban Board and Calendar are three
   lenses on the same tasks, so the user picks the view that matches the
   question they are asking, not a different tool.
5. **Warm, calm interface.** Terracotta and pastel tones, rounded cards, light
   and dark themes. A tool used every day should feel personal, not corporate.

## Collaboration model

CollabFlow started personal and grew a team layer without changing its core:

- **Three roles, one login screen:** Admin, Manager, User. The role on the
  account decides what a person can do, and every permission is enforced on
  the server, on every API route, never only in the UI.
- **Personal by default, shared by choice.** Personal projects stay private to
  their owner. A project becomes shared only when it is attached to a team,
  and then every team member can work on its tasks, with each task recording
  who actually created it.
- **Safe edges.** The last admin cannot be demoted, deactivated or deleted.
  Deleting a team returns its projects to their creators as personal projects.
  Deleting a user keeps the team projects they created, with the creator
  cleared. Nothing a user built disappears silently.

## System architecture

The defining architectural choice is **self-containment**:

```
Browser ──► Node server (one process)
              ├─ GET  /…     → built React app (SPA)
              └─ /api/…      → JSON REST API
              Data: one SQLite file on a persistent volume
```

- **One container, zero external services.** No Supabase, no Vercel, no cloud
  account. The Docker edition runs anywhere Docker runs, and all data lives
  in a single SQLite file (`collabflow.db`) on a named volume.
- **Built on Node built-ins, on purpose.** Auth (scrypt password hashing,
  hashed session tokens), TOTP two-factor authentication (RFC 6238 HMAC), and
  the database (`node:sqlite`) are implemented with Node's standard library.
  The only added runtime dependency is `qrcode`, for TOTP enrolment. Fewer
  dependencies means fewer supply-chain risks and nothing to break when a
  third-party service changes or shuts down.
- **Backup is a file copy.** Because the entire state is one SQLite file, a
  backup is a single consistent snapshot (`VACUUM INTO`), taken by script or
  from the admin panel, and a restore is putting the file back.
- **Security defaults.** Login rate-limiting, 30-day cookie sessions with only
  token hashes stored server-side, an 8-character password minimum, and
  `COOKIE_SECURE` behind HTTPS reverse proxies.

## Why this shape

A personal productivity tool should outlive the services it happens to be
hosted on. CollabFlow's architecture trades horizontal scale it does not need
for ownership, portability and simplicity it uses every day: one process, one
file, one command to run (`docker compose up -d --build`), and a complete
backup that fits on a USB stick.

## Credits

- **Rahil Sahu** ([@RahilSahu](https://github.com/RahilSahu)): idea, product
  design, user experience, collaboration model, and this architecture.
- **Tanish Sahu** ([@Tanishsahu13](https://github.com/Tanishsahu13)):
  development and implementation of the application.

# Independent Social Media Clone Applications

Each application below runs independently with its own database and receives published videos from **Repurpose.ai** through authenticated REST APIs (`multipart/form-data`).

| Folder | Application | Stack | Ports | Database |
|---|---|---|---|---|
| `instagram/instagram-clone-main/` | **Instagram Clone** | Next.js, TypeScript, Vitest | Web/API `:3001` | Independent DB |
| `youtube/youtube-clone-main/` | **YouTube Clone (`StreamTube`)** | Next.js (`client/`), Express + TS (`server/`) | Web `:3002` · API `:4000` | MongoDB (`youtube-clone`) |
| `facebook/facebook-clone-main/` | **Facebook Clone (`SocialBook`)** | Next.js (`client/`), Express + TS (`server/`) | Web `:3003` · API `:5000` | MongoDB (`facebook-clone`) |

> Note: Databases, `node_modules/`, uploaded media, and `.env` / `.env.local` files are excluded via the root `.gitignore`. Ensure local MongoDB (`127.0.0.1:27017`) is running before starting the YouTube and Facebook clones.

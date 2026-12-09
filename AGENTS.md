<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Check the system map before building

This repository is the **plan** (Teqneo Projects), one of the three systems
that make up Teqneo, alongside the hub and Teqneo Code. Before you add or
change a feature, a setting or a connection, read
`docs/system-map/README.md` and look the function up in
`docs/system-map/system-map.json`.

- Build it here only if `owner` is `plan`.
- If `plan` is only listed in `uses`, build the view: read from the owner,
  keep no copy, and label where the data comes from.
- Otherwise, or if the function is not in the map, stop and tell the person
  which system it belongs to. Propose a map entry rather than building it here.
- When a change ships, update the function's `today` status in the map and
  run `npm run verify:system-map`.

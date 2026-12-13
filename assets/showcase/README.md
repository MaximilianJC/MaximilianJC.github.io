# Portfolio previews

The home page shares one WebGL canvas between the greeting and the foreground project. During orbital navigation the browser moves the last rendered frame and the two other CAD previews using CSS transforms. When the motion settles, the canvas moves to the selected model. The four transparent WebP posters were rendered from those scenes. They keep the links usable while the models load or if WebGL is unavailable. Everything is served from this repository.

## Models

- The greeting, gallery and chess study share a compact export of all 273,353 triangles in the SO-101 web model, including every retained servo surface. The seven groups, six measured axes and parent hierarchy come from the original assembly. The greeting is a presentation pose. The full float model in `assets/robot` remains available for the chess study on older browsers without gzip streams.
- The leg comes from the visible bodies of the Fusion assembly “Bein V1 - Gabelanlenkung EF - FINAL” on 2026-12-12, after matching the roll servo housing to the other two HTD85H servos. The hidden test stand is excluded. The export contains 232 bodies in eight rigid groups. The web mesh keeps the socket heads and their round rims. The `threads` entries store the axes, centres and lengths of the M5 shafts in millimetres. `showcase.js` renders the 0.8 mm pitch with mipmapped colour and normal textures to reduce shimmer in motion. Hex keys in the leg manifest are the sRGB appearance colours.
- The question mark is generated in `showcase.js` from an extruded outline, a layered edge and hex fasteners.

Each JSON manifest describes a gzip-compressed buffer with byte offsets into the decompressed data. Each group contains XYZ signed 16-bit positions in hundredths of a millimetre, XYZ signed normalized 8-bit normals, padding to an even offset and unsigned 16-bit indices. All multibyte values are little-endian.

## Leg motion

`leg-motion.mjs` solves the 60 mm demonstration from three CAD foot targets. The foot travels from −48 to +12 mm, lifting 16 mm at the midpoint and returning at 194 mm below the hip. The web loop uses a 2.65 s period with zero roll. The two circle intersections solve the rocker and servo horn with 130 mm and 71 mm rods. The result is a kinematic visualization, independent of hardware calibration or controller timing.

Run `node scripts/test-leg.mjs` to check the packed geometry, reference angles, rigid link transforms, joint limits and cycle continuity. Serve the repository over HTTP to preview the ES modules. Use `index.html#projects` to bypass the intro.

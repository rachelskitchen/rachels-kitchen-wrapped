// Regenerates public/menu-images-cutout/ - background/plate removed
// versions of public/menu-images/*, used for the holiday single-item send
// (see go-to-order-collage/route.tsx). Run this after adding a new menu
// photo so its cutout exists too; skips any file that's already there.
//
//   npx tsx prisma/_make-cutouts.ts
//
// Needs @imgly/background-removal-node, which isn't a normal dependency -
// install it first with: npm install --no-save @imgly/background-removal-node
import { removeBackground } from "@imgly/background-removal-node";
import { readdirSync, writeFileSync, mkdirSync, existsSync } from "fs";
import path from "path";

async function main() {
  const srcDir = "public/menu-images";
  const dstDir = "public/menu-images-cutout";
  mkdirSync(dstDir, { recursive: true });

  const files = readdirSync(srcDir).filter((f) => /\.(jpg|png)$/i.test(f));
  console.log(`Checking ${files.length} images...`);

  for (const file of files) {
    const dstPath = path.join(dstDir, file.replace(/\.jpg$/i, ".png"));
    if (existsSync(dstPath)) continue;
    const start = Date.now();
    const blob = await removeBackground(path.join(srcDir, file));
    const buf = Buffer.from(await blob.arrayBuffer());
    writeFileSync(dstPath, buf);
    console.log(file, "->", dstPath, `(${Date.now() - start}ms)`);
  }
  console.log("All done.");
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});

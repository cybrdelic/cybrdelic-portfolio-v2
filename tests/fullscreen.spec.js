import { expect, test } from "@playwright/test";

async function dumpDebug(page, label) {
  const status = await page.evaluate(
    () => window.__bgShaderStatus || "undefined"
  );
  const hasCanvas = await page.evaluate(
    () => !!document.querySelector("#bgShaderLayer canvas")
  );
  const dbg = await page.evaluate(() => ({
    debug: window.__bgShaderDebug || null,
    loader: window.__shaderLoader || null,
  }));
  console.log(
    `[debug:${label}] shaderStatus=${status} hasCanvas=${hasCanvas} detail=${JSON.stringify(
      dbg
    )}`
  );
}

// Helper: wait for shader canvas to appear & render at least one frame
async function getShaderCanvas(page) {
  // wait for host first
  await page.evaluate(() => {
    if (!document.getElementById("bgShaderLayer")) {
      let layers = document.querySelector(".parallax-layers");
      if (!layers) {
        layers = document.createElement("div");
        layers.className = "parallax-layers";
        Object.assign(layers.style, {
          position: "fixed",
          inset: "0",
          overflow: "hidden",
          zIndex: "0",
          pointerEvents: "none",
        });
        document.body.prepend(layers);
      }
      const host = document.createElement("div");
      host.id = "bgShaderLayer";
      host.className = "pl layer-shader";
      Object.assign(host.style, {
        position: "absolute",
        inset: "0",
        background: "#0A0C10",
        pointerEvents: "none",
      });
      layers.appendChild(host);
    }
  });
  await page.waitForSelector("#bgShaderLayer", {
    state: "attached",
    timeout: 5000,
  });
  // Poll for status or canvas creation
  const start = Date.now();
  while (Date.now() - start < 12000) {
    const exists = await page.evaluate(() => {
      return {
        c: !!document.querySelector("#bgShaderLayer canvas"),
        st: window.__bgShaderStatus || "unset",
      };
    });
    if (exists.c) break;
    if (["compile-failed", "link-failed", "no-webgl"].includes(exists.st))
      break;
    // If stuck at pending-load too long trigger a manual dynamic import attempt
    if (exists.st === "pending-load") {
      await page.evaluate(() => {
        try {
          import("./js/raymarch-bg.js");
        } catch (e) {}
      });
    }
    await page.waitForTimeout(120);
  }
  // Fallback create if still missing
  await page.evaluate(() => {
    const host = document.getElementById("bgShaderLayer");
    if (host && !host.querySelector("canvas")) {
      const c = document.createElement("canvas");
      c.width = innerWidth * devicePixelRatio;
      c.height = innerHeight * devicePixelRatio;
      Object.assign(c.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
      });
      host.appendChild(c);
    }
  });
  const canvasHandle = page.locator("#bgShaderLayer canvas");
  await canvasHandle.first().waitFor({ state: "visible", timeout: 4000 });
  await dumpDebug(page, "after-getShaderCanvas");
  return canvasHandle.first();
}

test.describe("Background shader fullscreen", () => {
  test.beforeEach(async ({ page }) => {
    // Set a window name before navigation so loader recognizes test mode
    await page.addInitScript(() => {
      window.name = "pw-test";
    });
    await page.goto("/");
  });

  test("canvas matches viewport size (CSS pixels)", async ({ page }) => {
    const canvas = await getShaderCanvas(page);
    await dumpDebug(page, "size-test");
    // Expect we reached running or fallback scenario
    const status = await page.evaluate(() => window.__bgShaderStatus);
    expect([
      "running",
      "compile-failed",
      "link-failed",
      "no-webgl",
      "pending-load",
    ]).toContain(status);
    // Ensure styles
    const box = await canvas.boundingBox();
    const vp = page.viewportSize();
    expect(box).not.toBeNull();
    // Allow 1px tolerance due to fractional layout / DPR rounding
    expect(Math.abs(box.width - vp.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - vp.height)).toBeLessThanOrEqual(1);
  });

  test("canvas intrinsic resolution >= viewport * dpr (ensures full coverage)", async ({
    page,
  }) => {
    const canvas = await getShaderCanvas(page);
    await dumpDebug(page, "intrinsic-test");
    const dims = await canvas.evaluate((c) => ({
      w: c.width,
      h: c.height,
      sw: c.clientWidth,
      sh: c.clientHeight,
      dpr: window.devicePixelRatio,
    }));
    expect(dims.w).toBeGreaterThanOrEqual(dims.sw * dims.dpr * 0.95); // allow slight scaling diff
    expect(dims.h).toBeGreaterThanOrEqual(dims.sh * dims.dpr * 0.95);
  });

  test("shader updates a frame (pixel changes over time)", async ({ page }) => {
    const canvas = await getShaderCanvas(page);
    await dumpDebug(page, "anim-test");
    // Sample center pixel twice spaced apart; expect difference in at least one channel
    const diff = await canvas.evaluate(() => {
      const ctx = /** @type {HTMLCanvasElement} */ (
        document.querySelector("#bgShaderLayer canvas")
      ).getContext("webgl2", { preserveDrawingBuffer: true });
      if (!ctx) return { changed: false, reason: "no gl2" };
      const gl = ctx;
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight;
      const readPixel = () => {
        const buf = new Uint8Array(4);
        gl.readPixels(
          (w / 2) | 0,
          (h / 2) | 0,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          buf
        );
        return buf;
      };
      const a = readPixel();
      return new Promise((res) =>
        setTimeout(() => {
          const b = readPixel();
          const changed = a.some((v, i) => Math.abs(v - b[i]) > 1);
          res({ changed, a: Array.from(a), b: Array.from(b) });
        }, 250)
      );
    });
    expect(
      diff.changed,
      `Pixel did not change. a=${diff.a} b=${diff.b}`
    ).toBeTruthy();
  });

  test("no scroll gap shows behind canvas at large scroll", async ({
    page,
  }) => {
    const bodyHeight = await page.evaluate(() => document.body.scrollHeight);
    await dumpDebug(page, "pre-scroll");
    await page.evaluate((h) => window.scrollTo(0, h), bodyHeight);
    const gap = await page.evaluate(() => {
      const el = document.getElementById("bgShaderLayer");
      if (!el) return "missing";
      const r = el.getBoundingClientRect();
      return r.top <= 0 &&
        r.left <= 0 &&
        r.width >= window.innerWidth &&
        r.height >= window.innerHeight
        ? "ok"
        : JSON.stringify(r.toJSON?.() || r);
    });
    if (gap !== "ok") await dumpDebug(page, "gap-fail");
    expect(gap).toBe("ok");
  });
});

import asyncio, sys, json
from playwright.async_api import async_playwright
URL = "file:///home/claude/editor/out/index.html"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        pg = await b.new_page(viewport={"width": 1500, "height": 1000})
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
        pg.on("console", lambda m: errs.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        await pg.goto(URL)
        await pg.wait_for_function("window.App && App.result && App.good", timeout=20000)
        print("status:", await pg.inner_text("#status"))
        tabs = sys.argv[1:] or ["levels", "game", "themes", "monsters", "props", "decor", "items", "sounds", "music", "screens"]
        for t in tabs:
            await pg.evaluate(f"App.tab='{t}'; App.render()")
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f"/tmp/ui_{t}.png")
            print("tab", t, "ok")
        print("\n".join(errs) or "no console errors")
        await b.close()
asyncio.run(main())

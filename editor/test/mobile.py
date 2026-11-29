import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        for (w, hh, tag) in [(1500, 1000, "desk"), (390, 844, "phone")]:
            pg = await b.new_page(viewport={"width": w, "height": hh}, is_mobile=(tag == "phone"), has_touch=(tag == "phone"))
            await pg.goto("file:///home/claude/editor/out/index.html")
            await pg.wait_for_function("window.App && App.good", timeout=20000)
            await pg.wait_for_timeout(300)
            await pg.screenshot(path=f"/tmp/m_{tag}_levels.png", full_page=False)
            if tag == "phone":
                await pg.evaluate("window.scrollTo(0,0); document.querySelector('main').scrollTop = 700")
                await pg.screenshot(path=f"/tmp/m_{tag}_levels2.png")
        await b.close()
asyncio.run(main())

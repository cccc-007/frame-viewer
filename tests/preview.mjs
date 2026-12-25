import {chromium} from 'playwright-core'
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',headless:true, args:['--enable-unsafe-swiftshader','--no-proxy-server']})
try{
const page = await browser.newPage()
page.on('pageerror',e=>console.log(e))
page.on('console',m=>console.log(m.text()))
await page.goto(process.argv[2]||'http://127.0.0.1:8765/')
await page.waitForTimeout(800)
for (const [width,height] of [[1440,900],[390,844],[1280,720]]) {
await page.setViewportSize({width,height})
await page.waitForTimeout(250)
await page.screenshot({path:'docs/view'+width+'.png'})
console.log(await page.evaluate(()=>({w:innerWidth,h:innerHeight,secure:isSecureContext,ts:document.querySelector('.scroll').scrollHeight,ah:document.querySelector('.scroll').clientHeight,time:document.getElementById('time').innerText})))
}
}finally{await browser.close()}
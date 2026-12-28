import { canvasBlob, download, zipDownload, loadImage, toolIcon } from './tool-utils.js'
import { droppedFiles } from './files.js'
import { canvasDimensions, canvasFontFamily, createBMFontText, createImageFont, fitImageFontCanvas, glyphRectangle, inferImageCharacter, layoutBitmapText, packGlyphs, uniqueCharacters } from './bmfont-core.js'

const ascii = Array.from({length:95}, (_, i) => String.fromCodePoint(i + 32)).join('')
const defaults = ascii + '星匣游戏开发字体预览获得金币分数等级生命开始继续'
const imageFiles = /\.(png|jpe?g|webp|avif)$/i
const fontFiles = /\.(ttf|otf|woff2?)$/i
const supportedFiles = /\.(png|jpe?g|webp|avif|ttf|otf|woff2?)$/i
let mount, fontSequence = 0, imageSequence = 0

function createFontTool() {
  const page = document.createElement('div')
  page.className = 'devTool bmTool'
  page.innerHTML = `
    <div class="devHeading"><div><h1>BMFont 位图字体</h1><p>使用字体或散图制作字形，自定义画布并导出 PNG 与 FNT</p></div><span class="bmBadge">本地生成</span></div>
    <div class="devColumns bmColumns">
      <form class="devPanel bmSettings">
        <h2>${toolIcon('sliders')}字体设置</h2>
        <div class="bmSourceTabs" role="group" aria-label="字形来源"><button type="button" id="bmModeFont" aria-pressed="true">字体生成</button><button type="button" id="bmModeImages" aria-pressed="false">散图合成</button></div>
        <fieldset id="bmFontSettings" class="bmSettingsGroup">
          <label class="devField" for="bmFamily">系统字体<input id="bmFamily" list="bmFamilies" value="Microsoft YaHei" autocomplete="off"></label>
          <datalist id="bmFamilies"><option value="Microsoft YaHei"><option value="Arial"><option value="Consolas"><option value="Verdana"><option value="Georgia"><option value="sans-serif"><option value="serif"><option value="monospace"></datalist>
          <div class="devActions"><button type="button" id="bmLoadFont">${toolIcon('folder')}导入字体</button><button type="button" id="bmSystemFont" hidden>恢复系统字体</button></div>
          <input type="file" id="bmFontFile" accept=".ttf,.otf,.woff,.woff2" hidden>
          <small id="bmFontSource" class="devMeta">可输入已安装的字体名称，或拖入 TTF、OTF、WOFF 字体文件</small>
          <div class="bmGrid">
            <label class="devField" for="bmSize">字号<input id="bmSize" type="number" min="8" max="256" step="1" value="48" required></label>
            <label class="devField" for="bmColor">文字颜色<input id="bmColor" type="color" value="#ffffff"></label>
            <label class="devField" for="bmLineGap">行间距（px）<input id="bmLineGap" type="number" min="0" max="128" value="6" step="1" required></label>
          </div>
          <div class="devActions"><label class="devCheck"><input type="checkbox" id="bmBold">加粗</label><label class="devCheck"><input type="checkbox" id="bmItalic">斜体</label></div>
          <label class="devField" for="bmChars">包含字符 <span id="bmCount"></span><textarea id="bmChars" rows="5" spellcheck="false"></textarea></label>
          <div class="devActions bmPresets"><button type="button" data-bm-chars="digits">数字与符号</button><button type="button" data-bm-chars="ascii">ASCII</button><button type="button" data-bm-chars="sample">加入预览文字</button></div>
        </fieldset>
        <fieldset id="bmImageSettings" class="bmSettingsGroup" hidden disabled>
          <div id="bmImageDrop"><strong>${toolIcon('image')}拖入字形散图</strong><small>PNG、JPG、WebP、AVIF<br>默认取文件名末尾字符，例如 num_0.png → 0</small>
            <div class="devActions"><button type="button" id="bmImageAdd">${toolIcon('plus')}添加图片</button><button type="button" id="bmImageFolder">${toolIcon('folder')}文件夹</button></div>
          </div>
          <input type="file" id="bmImageFiles" accept=".png,.jpg,.jpeg,.webp,.avif" multiple hidden><input type="file" id="bmImageDir" webkitdirectory multiple hidden>
          <div class="bmGrid"><label class="devField" for="bmImageLineHeight">行高（px）<input id="bmImageLineHeight" type="number" min="1" max="8192" step="1" placeholder="自动，按最高图片"></label><label class="devField" for="bmImageBase">基线（px）<input id="bmImageBase" type="number" min="0" max="8192" step="1" placeholder="自动，等于行高"></label></div>
          <small class="devMeta">图片保持原始大小和透明边缘。导入后可在右侧逐张设置字符、字间距与偏移，预览会自动更新。</small>
        </fieldset>
        <div class="bmCanvasSettings">
          <h3>画布与导出</h3>
          <label class="devCheck" id="bmImageAutoSizeField" hidden><input id="bmImageAutoSize" type="checkbox" checked>自动适配散图尺寸</label>
          <small class="devMeta" id="bmImageAutoSizeHint" hidden>按图片原尺寸、留白和间隔计算紧凑画布。直接修改宽高可切换为手动。</small>
          <div class="bmGrid"><label class="devField" for="bmWidth">画布宽度（px）<input id="bmWidth" type="number" min="1" max="8192" step="1" value="1024" required></label><label class="devField" for="bmHeight">画布高度（px）<input id="bmHeight" type="number" min="1" max="8192" step="1" value="1024" required></label></div>
          <label class="devField" for="bmAtlasSize">尺寸预设<select id="bmAtlasSize"><option value="custom">自定义宽高</option><option value="256">256 × 256</option><option value="512">512 × 512</option><option value="1024" selected>1024 × 1024</option><option value="2048">2048 × 2048</option><option value="4096">4096 × 4096</option></select></label>
          <label class="devField" for="bmPadding">字形四周留白（px）<input id="bmPadding" type="number" min="0" max="32" value="2" step="1" required></label>
          <label class="devField" for="bmName">导出文件名<input id="bmName" value="game-font" maxlength="80" required></label>
        </div>
        <button class="primary" id="bmGenerate" type="submit">${toolIcon('plus')}生成位图字体</button>
        <small class="devMeta bmScope" id="bmScope">按 Unicode 码点生成单页字体，不包含字偶距和连字排版。缺少字形时浏览器会使用备用字体。</small>
      </form>
      <section class="devPanel bmOutput">
        <div class="bmOutputHeading"><h2>${toolIcon('image')}字体预览</h2><div class="bmViewTabs" role="group" aria-label="字体预览方式"><button id="bmViewText" type="button" aria-pressed="true">文字效果</button><button id="bmViewAtlas" type="button" aria-pressed="false">字形图集</button></div></div>
        <div id="bmNotice" class="devNotice" role="status" hidden></div>
        <div id="bmTextView">
          <label class="devField" for="bmSample">预览文字<textarea id="bmSample" rows="2" maxlength="2000" spellcheck="false">StarKit 0123456789\n游戏开发 字体预览</textarea></label>
          <div class="bmCanvasWrap checker"><canvas id="bmTextPreview" aria-label="位图字体文字预览"></canvas></div>
          <small id="bmMissing" class="devMeta" role="status"></small>
        </div>
        <div id="bmAtlasView" hidden><div class="bmCanvasWrap bmAtlasWrap checker"><canvas id="bmAtlas" aria-label="位图字体图集"></canvas></div><small class="devMeta">透明背景 PNG，预览按容器缩放，导出保留原始像素</small></div>
        <div id="bmStats" class="devMeta" role="status">尚未生成</div>
        <div class="devActions bmExports"><button class="primary" id="bmExport" type="button" disabled>${toolIcon('download')}下载 PNG + FNT ZIP</button><button id="bmPng" type="button" disabled>下载 PNG</button><button id="bmFnt" type="button" disabled>下载 FNT</button></div>
        <small class="devMeta">将同名 PNG 和 FNT 放在同一目录后导入引擎。预览使用生成的图集与字形坐标绘制。</small>
        <section id="bmImagesEditor" hidden><div class="bmOutputHeading"><h2>字形图片 <span id="bmImageCount">0</span></h2><button id="bmImageClear" type="button">${toolIcon('trash')}清空散图</button></div><p class="devMeta">每张图片对应一个字符。字间距决定绘制下一个字符前移动的距离，偏移用于微调当前位置。</p><div id="bmImageList"></div><div id="bmImagesEmpty" class="devEmpty">拖入数字、美术字或符号图片<br>设置对应字符即可合成为位图字体</div></section>
      </section>
    </div>`
  const $ = id => page.querySelector('#' + id)
  $('bmChars').value = defaults
  const form = page.querySelector('form')
  let mode='font',result,loadedFont,loadedName='',busy=false,generating=false,revision=0,generateTimer
  let images=[],imageSampleEdited=false,mounted=false
  const results={font:null,images:null},dirty={font:true,images:true}
  const samples={font:$('bmSample').value,images:''}
  const exportButtons=['bmExport','bmPng','bmFnt'].map($)

  function notice(message='',error=false) { $('bmNotice').textContent=message; $('bmNotice').hidden=!message; $('bmNotice').dataset.error=String(error) }
  function updateButtons() {
    for(const button of exportButtons)button.disabled=!result || dirty[mode] || busy
    for(const element of form.querySelectorAll('button,input,select,textarea'))element.disabled=busy && (!generating || element.matches('button,input[type=file]'))
    for(const element of $('bmImageList').querySelectorAll('button,input'))element.disabled=busy && (!generating || element.tagName==='BUTTON')
    $('bmImageClear').disabled=busy || !images.length
    $('bmFontSettings').disabled=mode!=='font' || busy && !generating;$('bmImageSettings').disabled=mode!=='images' || busy && !generating
    $('bmFamily').disabled=busy && !generating || !!loadedFont
  }
  function syncPreset() {
    const width=$('bmWidth').value,height=$('bmHeight').value
    $('bmAtlasSize').value=width===height && ['256','512','1024','2048','4096'].includes(width)?width:'custom'
  }
  function fitImageCanvas() {
    if(mode!=='images' || !$('bmImageAutoSize').checked || !images.length)return
    const dimensions=fitImageFontCanvas(images,Number($('bmPadding').value))
    if(Number($('bmWidth').value)!==dimensions.width || Number($('bmHeight').value)!==dimensions.height){
      $('bmWidth').value=dimensions.width
      $('bmHeight').value=dimensions.height
      dirty.font=true
    }
    syncPreset()
  }
  function schedule() {clearTimeout(generateTimer);if(mounted && mode==='images' && images.length)generateTimer=setTimeout(()=>generate(true),180)}
  function markDirty(shared=false) {
    ++revision;dirty[mode]=true
    if(shared)dirty.font=dirty.images=true
    updateButtons();$('bmCount').textContent=uniqueCharacters($('bmChars').value).length+' 个字符'
    notice(mode==='images'?'设置已修改，正在更新预览…':'设置已修改，请重新生成后导出。');schedule()
  }
  function outputName() {return $('bmName').value.replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/[. ]+$/,'').trim() || 'game-font'}
  function paintText() {
    if(!result)return
    const canvas=$('bmTextPreview'),layout=layoutBitmapText($('bmSample').value,result.font,1000),padding=24,maxEdge=4096
    canvas.width=Math.max(320,Math.min(maxEdge,Math.ceil(layout.width+padding*2)));canvas.height=Math.max(170,Math.min(maxEdge,Math.ceil(layout.height+padding*2)))
    const ctx=canvas.getContext('2d')
    for(const {glyph,x,y} of layout.draws)ctx.drawImage(result.canvas,glyph.x,glyph.y,glyph.width,glyph.height,x-layout.minX+padding,y-layout.minY+padding,glyph.width,glyph.height)
    const messages=[]
    if(layout.missing.length)messages.push('图集中缺少 '+layout.missing.slice(0,24).map(c=>c===' '?'空格':c).join(' ')+(mode==='font'?'，可点击“加入预览文字”后重新生成':'，请添加对应散图或调整字符映射'))
    if(layout.width+padding*2>maxEdge || layout.height+padding*2>maxEdge)messages.push('文字预览仅显示前 4096 × 4096 像素，导出字形不受影响')
    $('bmMissing').textContent=messages.join('。')
  }
  function paintResult() {
    const atlas=$('bmAtlas')
    if(!result){atlas.width=atlas.height=1;$('bmTextPreview').width=320;$('bmTextPreview').height=170;$('bmStats').textContent=mode==='images'?'添加字形图片后自动生成':'尚未生成';$('bmMissing').textContent='';return}
    atlas.width=result.font.width;atlas.height=result.font.height;atlas.getContext('2d').drawImage(result.canvas,0,0);paintText()
    const used=result.font.glyphs.reduce((n,g)=>n+g.width*g.height,0)
    $('bmStats').textContent=`${result.font.glyphs.length} 个字符 · ${result.font.width} × ${result.font.height} · 行高 ${result.font.lineHeight} px · 图集占用 ${(used/(result.font.width*result.font.height)*100).toFixed(1)}%`
  }
  function showView(atlasView) {$('bmTextView').hidden=atlasView;$('bmAtlasView').hidden=!atlasView;$('bmViewText').setAttribute('aria-pressed',String(!atlasView));$('bmViewAtlas').setAttribute('aria-pressed',String(atlasView))}
  function setMode(next) {
    if(next===mode || busy)return
    clearTimeout(generateTimer);++revision;samples[mode]=$('bmSample').value;mode=next;page.dataset.source=mode;result=results[mode];$('bmSample').value=samples[mode]
    $('bmModeFont').setAttribute('aria-pressed',String(mode==='font'));$('bmModeImages').setAttribute('aria-pressed',String(mode==='images'))
    $('bmFontSettings').hidden=mode!=='font';$('bmImageSettings').hidden=mode!=='images';$('bmImagesEditor').hidden=mode!=='images'
    $('bmImageAutoSizeField').hidden=mode!=='images';$('bmImageAutoSizeHint').hidden=mode!=='images'
    $('bmScope').textContent=mode==='font'?'按 Unicode 码点生成单页字体，不包含字偶距和连字排版。缺少字形时浏览器会使用备用字体。':'每张散图映射一个 Unicode 字符，保留原图像素与透明边缘。画布不足或字符重复时会提示调整。'
    paintResult();updateButtons();showView(mode==='images');notice()
    if(mode==='images' && dirty.images)schedule()
  }
  function syncImageSample() {if(!imageSampleEdited){samples.images=images.map(i=>i.character).join('');if(mode==='images')$('bmSample').value=samples.images}}
  function renderImages() {
    $('bmImageList').replaceChildren();$('bmImageCount').textContent=images.length;$('bmImagesEmpty').hidden=!!images.length
    for(const item of images){
      const row=document.createElement('div');row.className='bmImageRow';row.dataset.imageKey=item.key
      const heading=document.createElement('div');heading.className='bmImageRowHeading'
      const thumb=document.createElement('canvas');thumb.width=48;thumb.height=48
      const scale=Math.min(44/item.width,44/item.height);thumb.getContext('2d').drawImage(item.image,(48-item.width*scale)/2,(48-item.height*scale)/2,item.width*scale,item.height*scale)
      const text=document.createElement('span'),name=document.createElement('strong'),size=document.createElement('small');name.textContent=item.name;size.textContent=`${item.width} × ${item.height} px`;text.append(name,size)
      const remove=document.createElement('button');remove.type='button';remove.dataset.glyphRemove='';remove.setAttribute('aria-label','移除 '+item.name);remove.innerHTML=toolIcon('x')
      remove.onclick=()=>{if(busy)return;images=images.filter(i=>i!==item);syncImageSample();renderImages();markDirty();if(!images.length)clearImageResult()}
      heading.append(thumb,text,remove)
      const fields=document.createElement('div');fields.className='bmImageMetrics'
      for(const [key,label] of [['character','字符'],['xadvance','字间距'],['xoffset','横向偏移'],['yoffset','纵向偏移']]){
        const field=document.createElement('label');field.className='devField';field.textContent=label
        const input=document.createElement('input');input.type=key==='character'?'text':'number';input.value=item[key];input.setAttribute('aria-label',item.name+' '+label)
        if(key==='character'){input.dataset.glyphChar='';input.autocomplete='off';input.spellcheck=false}else{input.dataset['glyph'+key.charAt(0).toUpperCase()+key.slice(1)]='';input.step='1'}
        input.oninput=()=>{item[key]=input.value;syncImageSample();markDirty()};field.append(input);fields.append(field)
      }
      row.append(heading,fields);$('bmImageList').append(row)
    }
    updateButtons()
  }
  function clearImageResult(){clearTimeout(generateTimer);results.images=null;if(mode==='images'){result=null;paintResult();updateButtons();notice('请添加字形图片。')}}
  async function addImages(input){
    if(busy)return
    const files=[...await input].filter(file=>imageFiles.test(file.name))
    if(!files.length)return notice('请选择 PNG、JPG、WebP 或 AVIF 图片。',true)
    setMode('images');clearTimeout(generateTimer);busy=true;updateButtons();notice('正在读取字形图片…')
    const errors=[]
    try{
      for(const file of files){try{const image=await loadImage(file);if(image.naturalWidth>8192 || image.naturalHeight>8192)throw new Error('图片单边不能超过 8192 像素');images.push({key:'image-'+(++imageSequence),name:file.name,image,character:inferImageCharacter(file.name),width:image.naturalWidth,height:image.naturalHeight,xoffset:0,yoffset:0,xadvance:image.naturalWidth})}catch(error){errors.push(file.name+' '+error.message)}}
      syncImageSample();renderImages();markDirty()
    }finally{busy=false;updateButtons()}
    if(images.length)await generate()
    if(errors.length)notice(errors.slice(0,3).join('；'),true)
  }
  async function generate(automatic=false){
    clearTimeout(generateTimer)
    if(busy)return
    try{fitImageCanvas()}catch(error){dirty.images=true;updateButtons();notice(error.message,true);return}
    if(!form.checkValidity()){
      if(!automatic)form.reportValidity()
      notice('请检查画布尺寸和生成设置，数值需为输入范围内的整数。',true)
      return
    }
    let dimensions
    try{dimensions=canvasDimensions({width:Number($('bmWidth').value),height:Number($('bmHeight').value)})}catch(error){return notice(error.message,true)}
    const activeMode=mode,generation=++revision,padding=Number($('bmPadding').value)
    busy=true;generating=true;updateButtons();notice('正在生成字形图集…')
    try{
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');let font
      if(activeMode==='images'){
        const source=images.map(image=>({...image,...Object.fromEntries(['xoffset','yoffset','xadvance'].map(key=>[key,image[key]===''?NaN:Number(image[key])]))}))
        font=createImageFont(source,{...dimensions,padding,lineHeight:$('bmImageLineHeight').value===''?undefined:Number($('bmImageLineHeight').value),base:$('bmImageBase').value===''?undefined:Number($('bmImageBase').value),face:outputName()})
        canvas.width=font.width;canvas.height=font.height
        const map=new Map(images.map(i=>[i.key,i]));for(const glyph of font.glyphs)ctx.drawImage(map.get(glyph.key).image,glyph.x+padding,glyph.y+padding)
      }else{
        const characters=uniqueCharacters($('bmChars').value)
        if(!characters.length)throw new Error('请至少输入一个可见字符或空格。')
        if(characters.length>2048)throw new Error('单次最多生成 2048 个不同字符，请减少字符。')
        const size=Number($('bmSize').value),lineGap=Number($('bmLineGap').value),bold=$('bmBold').checked,italic=$('bmItalic').checked
        const family=loadedFont?loadedFont.family:$('bmFamily').value.trim() || 'sans-serif',cssFont=`${italic?'italic ':''}${bold?'bold ':''}${size}px ${canvasFontFamily(family)}`,color=$('bmColor').value
        await document.fonts.load(cssFont);if(generation!==revision)return
        ctx.font=cssFont;ctx.textBaseline='alphabetic';ctx.fontKerning='none'
        const measures=characters.map(character=>({character,metrics:ctx.measureText(character)})),sample=ctx.measureText('Mg国')
        const ascent=Math.ceil(Math.max(sample.fontBoundingBoxAscent || size*0.8,...measures.map(({metrics})=>metrics.actualBoundingBoxAscent))),descent=Math.ceil(Math.max(sample.fontBoundingBoxDescent || size*0.2,...measures.map(({metrics})=>metrics.actualBoundingBoxDescent)))
        const glyphs=packGlyphs(measures.map(({character,metrics})=>({character,id:character.codePointAt(0),...glyphRectangle(metrics,ascent)})),dimensions,padding)
        canvas.width=dimensions.width;canvas.height=dimensions.height;ctx.font=cssFont;ctx.textBaseline='alphabetic';ctx.fontKerning='none';ctx.fillStyle=color
        for(const glyph of glyphs)if(glyph.width && glyph.height)ctx.fillText(glyph.character,glyph.x-glyph.xoffset,glyph.y+ascent-glyph.yoffset)
        font={face:loadedName || family,size,bold,italic,padding,...dimensions,base:ascent,lineHeight:ascent+descent+lineGap,glyphs}
      }
      const png=await canvasBlob(canvas);if(generation!==revision)return
      result={canvas,font,png};results[activeMode]=result;dirty[activeMode]=false;paintResult();notice('字体已生成，可以下载 PNG 与 FNT。')
    }catch(error){dirty[activeMode]=true;notice(error.message || '字体生成失败，请调整设置后重试。',true)}
    finally{busy=false;generating=false;updateButtons();if(generation!==revision)schedule()}
  }
  async function loadFont(file){
    if(!file || busy)return
    if(!fontFiles.test(file.name))return notice('请选择 TTF、OTF、WOFF 或 WOFF2 字体文件。',true)
    if(file.size>32*1024*1024)return notice('字体文件超过 32 MB，请选择较小的字体文件。',true)
    setMode('font');clearTimeout(generateTimer);const loadRevision=++revision;busy=true;updateButtons();notice('正在读取字体文件…')
    try{
      const face=new FontFace('StarKitBMFont'+(++fontSequence),await file.arrayBuffer());await face.load();if(loadRevision!==revision)return
      if(loadedFont)document.fonts.delete(loadedFont);document.fonts.add(face);loadedFont=face;loadedName=file.name.replace(/\.[^.]+$/,'')
      $('bmFontSource').textContent='已导入 '+file.name;$('bmSystemFont').hidden=false;markDirty();notice('字体已导入，请点击“生成位图字体”。')
    }catch{notice('字体无法读取，请检查文件格式。',true)}finally{busy=false;updateButtons()}
  }
  form.onsubmit=event=>{event.preventDefault();generate()}
  form.addEventListener('input',event=>{
    const id=event.target.id
    if(['bmFontFile','bmImageFiles','bmImageDir','bmName'].includes(id))return
    if(['bmWidth','bmHeight'].includes(id)){
      if(mode==='images')$('bmImageAutoSize').checked=false
      syncPreset()
    }
    markDirty(['bmWidth','bmHeight','bmPadding'].includes(id))
  })
  form.addEventListener('change',event=>{
    const id=event.target.id;if(['bmFontFile','bmImageFiles','bmImageDir','bmName'].includes(id))return
    if(id==='bmAtlasSize'){
      if(mode==='images')$('bmImageAutoSize').checked=false
      if($('bmAtlasSize').value!=='custom')$('bmWidth').value=$('bmHeight').value=$('bmAtlasSize').value
    }
    if(['bmWidth','bmHeight'].includes(id))syncPreset();markDirty(['bmWidth','bmHeight','bmPadding','bmAtlasSize'].includes(id))
  })
  $('bmSample').oninput=()=>{samples[mode]=$('bmSample').value;if(mode==='images')imageSampleEdited=true;paintText()}
  $('bmModeFont').onclick=()=>setMode('font');$('bmModeImages').onclick=()=>setMode('images')
  $('bmLoadFont').onclick=()=>$('bmFontFile').click();$('bmFontFile').onchange=e=>{const file=e.target.files[0];e.target.value='';loadFont(file)}
  $('bmImageAdd').onclick=()=>$('bmImageFiles').click();$('bmImageFolder').onclick=()=>$('bmImageDir').click()
  for(const id of ['bmImageFiles','bmImageDir'])$(id).onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)addImages(files).catch(error=>notice(error.message,true))}
  $('bmImageClear').onclick=()=>{if(busy)return;images=[];imageSampleEdited=false;samples.images='';$('bmSample').value='';markDirty();renderImages();clearImageResult()}
  $('bmSystemFont').onclick=()=>{if(loadedFont)document.fonts.delete(loadedFont);loadedFont=null;loadedName='';$('bmSystemFont').hidden=true;$('bmFontSource').textContent='可输入已安装的字体名称，或拖入 TTF、OTF、WOFF 字体文件';markDirty()}
  page.querySelectorAll('[data-bm-chars]').forEach(button=>{button.onclick=()=>{$('bmChars').value=button.dataset.bmChars==='digits'?'0123456789.,:+-/%× ':button.dataset.bmChars==='ascii'?ascii:uniqueCharacters($('bmChars').value+$('bmSample').value).join('');markDirty()}})
  $('bmViewText').onclick=()=>showView(false);$('bmViewAtlas').onclick=()=>showView(true)
  const descriptor=name=>new Blob([createBMFontText(result.font,name+'.png')],{type:'text/plain;charset=utf-8'})
  $('bmPng').onclick=()=>{if(result && !dirty[mode])download(result.png,outputName()+'.png')};$('bmFnt').onclick=()=>{if(result && !dirty[mode])download(descriptor(outputName()),outputName()+'.fnt')}
  $('bmExport').onclick=async()=>{if(!result || dirty[mode] || busy)return;const name=outputName();busy=true;updateButtons();try{await zipDownload([{name:name+'.png',data:result.png},{name:name+'.fnt',data:descriptor(name)}],name+'.zip')}catch(error){notice(error.message || '导出失败，请重试。',true)}finally{busy=false;updateButtons()}}
  $('bmCount').textContent=uniqueCharacters(defaults).length+' 个字符';renderImages()
  return root=>{
    root.append(page);mounted=true;const controller=new AbortController(),{signal}=controller
    document.addEventListener('dragover',event=>{if(!event.dataTransfer.types.includes('Files'))return;event.preventDefault();event.dataTransfer.dropEffect=busy?'none':'copy';page.classList.toggle('dragging',!busy)},{signal})
    document.addEventListener('dragleave',event=>{if(!event.relatedTarget)page.classList.remove('dragging')},{signal})
    document.addEventListener('drop',event=>{event.preventDefault();page.classList.remove('dragging');if(busy || document.querySelector('dialog[open]'))return;droppedFiles(event.dataTransfer,supportedFiles).then(files=>files.some(file=>imageFiles.test(file.name))?addImages(files):loadFont(files.find(file=>fontFiles.test(file.name)))).catch(error=>notice(error.message,true))},{signal})
    document.addEventListener('keydown',event=>{if((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='o' && !document.querySelector('dialog[open]')){event.preventDefault();if(!busy)$(mode==='images'?'bmImageAdd':'bmLoadFont').click()}},{signal})
    if(!result && !busy && mode==='font')generate();else if(mode==='images' && dirty.images)schedule()
    return()=>{mounted=false;clearTimeout(generateTimer);controller.abort();page.classList.remove('dragging')}
  }
}

export function mountBMFont(root){mount??=createFontTool();return mount(root)}

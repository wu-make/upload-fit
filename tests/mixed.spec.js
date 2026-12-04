import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile, writeFile} from 'node:fs/promises';
test('混合照片与文字 PDF 保留页尺寸、页数及顺序',async({page},info)=>{
  await page.goto('./');
  const bytes=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=200;c.height=400;
    const ctx=c.getContext('2d');ctx.fillStyle='#70a050';ctx.fillRect(0,0,200,400);
    return c.toDataURL('image/png').split(',')[1];
  });
  const original=await PDFDocument.create();
  original.addPage([320,500]).drawText('UploadFit order check',{x:35,y:200});
  await page.locator('.picker').setInputFiles([
    {name:'first.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')},
    {name:'second.pdf',mimeType:'application/pdf',buffer:Buffer.from(await original.save())}
  ]);
  await page.getByRole('button',{name:'整理并检查文件'}).click();
  const event=page.waitForEvent('download');await page.locator('.action').click();
  const file=await readFile(await (await event).path());
  const pdf=await PDFDocument.load(file);expect(pdf.getPages().map(p=>p.getSize())).toEqual([{width:150,height:300},{width:320,height:500}]);
  await writeFile(info.outputPath('mixed.pdf'),file);
});

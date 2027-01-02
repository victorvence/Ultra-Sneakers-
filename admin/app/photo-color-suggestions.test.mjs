import {strict as a} from 'node:assert';
import {colorTokens,labelSuggestion,inventoryMatch,pixelSuggestion,cleanPhotoMap,pendingPhotoColors,planProductActivation} from './photo-color-suggestions.mjs';
a.deepEqual(colorTokens('White / University Red / Navy Blue'),['White','Red','Navy Blue']);
a.equal(inventoryMatch('University Red / White',['White / Red','Red','Black']),'White / Red');
a.equal(inventoryMatch('White / Red',['White / Red','Red / White']),'White / Red');
a.equal(inventoryMatch('University Red / White',['White / Red','Red / White']),null);
a.equal(labelSuggestion('NIKE AIR FORCE 1\nCOLOR: WHITE / UNIVERSITY RED\nSTYLE: 1234567',['White / Red']).name,'White / Red');
a.equal(labelSuggestion('AIR FORCE 1 RED\nSTYLE 123',[]),null);
a.equal(labelSuggestion('COLOUR: BROWN / GOLD | MODEL 8798',[]).name,'Brown / Gold');
const w=100,h=100;
function picture(bg,center){
 const pixels=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const c=x>23&&x<77&&y>30&&y<70?center(x,y):bg;pixels.set([...c,255],(y*w+x)*4)}
 return pixels;
}
a.equal(pixelSuggestion(picture([245,245,245],()=>[230,22,48]),w,h).name,'Red');
a.equal(pixelSuggestion(picture([245,245,245],()=>[15,15,15]),w,h).name,'Black');
a.equal(pixelSuggestion(picture([245,245,245],x=>x<50?[210,25,30]:[20,35,193]),w,h).name.includes('Red'),true);
a.equal(pixelSuggestion(picture([240,240,240],()=>[240,240,240]),w,h),null);
const x='https://store.example/x',y='https://store.example/y';
a.deepEqual(cleanPhotoMap([x,y],{[x]:'Brown / Gold',[y]:' Baby Pink ',bad:'Red'}),{[x]:'Brown / Gold',[y]:'Baby Pink'});
a.deepEqual(cleanPhotoMap([y,x],{[x]:'Brown / Gold',[y]:'Baby Pink'}),{[y]:'Baby Pink',[x]:'Brown / Gold'});
a.deepEqual(cleanPhotoMap([y],{[x]:'Brown / Gold',[y]:'Baby Pink'}),{[y]:'Baby Pink'});
a.deepEqual(pendingPhotoColors({[x]:'Brown / Gold',[y]:'Baby Pink'},['Baby Pink']),['Brown / Gold']);
a.deepEqual(planProductActivation(true,false,false,false,[]),{active:false,waiting:true});
a.deepEqual(planProductActivation(true,false,true,true,[{stock:0,allow_preorder:false}]),{active:false,waiting:true});
a.deepEqual(planProductActivation(true,false,true,true,[{stock:1}]),{active:true,waiting:false});
a.deepEqual(planProductActivation(true,false,true,true,[{stock:0,allow_preorder:true,preorder_delivery_days:15}]),{active:true,waiting:false});
a.deepEqual(planProductActivation(true,true,true,false,[]),{active:true,waiting:false});
console.log('Photo color suggestion, map preservation and safe draft activation passed.');

const {preferredPhotoGuess,mergeDetectedPhotoColors}=await import('./photo-color-suggestions.mjs');
const imageGuess={name:'Brown',source:'visual'},labelGuess={name:'Brown / Gold',source:'label'};
a.deepEqual(preferredPhotoGuess(imageGuess,labelGuess),labelGuess);
a.equal(preferredPhotoGuess(labelGuess,imageGuess),labelGuess);
a.equal(preferredPhotoGuess(null,{name:'',source:'visual'}),null);
const detected=new Map([[x,labelGuess],[y,imageGuess]]);
a.deepEqual(mergeDetectedPhotoColors([x,y],{},detected,new Set()),{[x]:'Brown / Gold',[y]:'Brown'});
a.deepEqual(mergeDetectedPhotoColors([x,y],{[x]:'Navy Blue'},detected,new Set([x])),{[x]:'Navy Blue',[y]:'Brown'});
a.deepEqual(mergeDetectedPhotoColors([x],{},detected,new Set([x])),{});
a.deepEqual(mergeDetectedPhotoColors([x],{[x]:'White'},new Map([[y,imageGuess]]),new Set()),{[x]:'White'});
console.log('Direct automatic assignment, printed-label refinement, manual lock, clear and save snapshots passed.');

// Regression: printed studio labels may be on separate lines, include a
// language-specific color, or carry the model number beside a colorway.
const studioLabels=[
 ['M76584 | CAMEL / MONOGRAM\nCOLOR:\nCOLLECTION:\nCAMEL / CLASSIC MONOGRAM','Camel / Classic Monogram'],
 ['M76586 | NOIR / MONOGRAM\nOLOR:\nCOL\nNOIR / CLASSIC MONOGRAM','Noir / Classic Monogram'],
 ['M76585 | OFF-WHITE / MONOGRAM\nCOLOR:\nCC\nOFF-WHITE / CLASSIC MONOGRAM | SI','Off-White / Classic Monogram'],
 ['M76593 | ROSE PALE / MONOGRAM','Rose Pale / Monogram'],
 ['COLOR:\nCOLLE!\n; OLIVE KHAKI / MONOGRAM','Olive Khaki / Monogram'],
 ['M76587 | MIDNIGHT NAVY / MONOGRAM','Midnight Navy / Monogram'],
 ['| COLOR: CHOCOLATE / DAMIER EBENE |','Chocolate / Damier Ebene'],
 ['M76589 | BORDEAUX / MONOGRAM','Bordeaux / Monogram'],
 ['M76592 | GRAPHITE / ECLIPSE','Graphite / Monogram Eclipse'],
 ['COLOR:\nCOLLECTION:\nECRU / CLASSIC MONOGRAM','Ecru / Classic Monogram'],
];
for(const [label,expected] of studioLabels)a.equal(labelSuggestion(label)?.name,expected);
a.equal(labelSuggestion('M76584 | CAMEL / MONOGRAM',['Brown'])?.name,'Camel / Monogram');
a.equal(labelSuggestion('M76585 | OFF-WHITE / MONOGRAM',['White'])?.name,'Off-White / Monogram');
a.equal(labelSuggestion('COLOR:\nCOLLECTION:\nSIGNATURE ACCESSORIES'),null);
const {capPixelSuggestion}=await import('./photo-color-suggestions.mjs');
function studioCap(crown,brim){
 const width=112,height=84,rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const px=x/width,py=y/height;
  const c=px>.34&&px<.79&&py>.21&&py<.58?crown:px>.22&&px<.65&&py>.57&&py<.78?brim:[201,207,210];
  rgba.set([...c,255],(y*width+x)*4);
 }
 return [rgba,width,height];
}
const capColors=[
 [[162,127,90],[102,82,70],'Tan / Brown'],
 [[31,31,33],[108,89,77],'Black / Brown'],
 [[220,214,203],[98,79,67],'Off White / Brown'],
 [[226,198,194],[102,82,72],'Baby Pink / Brown'],
 [[108,103,76],[99,81,69],'Olive Green / Brown'],
 [[42,50,72],[96,79,68],'Navy Blue / Brown'],
 [[87,62,53],[112,87,76],'Brown'],
 [[108,39,49],[98,78,66],'Burgundy / Brown'],
 [[78,78,81],[78,79,83],'Dark Gray'],
 [[217,208,193],[103,84,72],'Off White / Brown'],
];
for(const [crown,brim,expected] of capColors)a.equal(capPixelSuggestion(...studioCap(crown,brim))?.name,expected);
console.log('Studio colorway labels and separate cap crown/brim color analysis passed.');

// Regressions from a studio boot colorway layout: OCR can read the color
// directly beneath the model name, not just a tiny boxed COLOR heading.
const bootsLabels=[
 ['BLACK / WHITE','Black / White'],
 ['BEIGE / WHITE LOGO','Beige / White Logo'],
 ['DARK BEIGE / KHAKI','Dark Beige / Khaki'],
 ['ROSE PINK / WHITE','Rose Pink / White'],
 ['BEIGE / WHITE TRIM','Beige / White Trim'],
 ['BLACK / WHITE TRIM','Black / White Trim'],
 ['CHOCOLATE / BLACK','Chocolate / Black']
];
for(const [printed,expected] of bootsLabels){
 a.equal(labelSuggestion('BRAND\nCC LOGO RUBBER RAIN BOOTS\n'+printed)?.name,expected);
 a.equal(labelSuggestion('COLOR: '+printed)?.name,expected);
}
a.equal(labelSuggestion('MODEL / SIGNATURE ACCESSORIES'),null);
a.equal(labelSuggestion('COLOR: BEIGE / WHITE TRIM',['Beige / White Logo'])?.name,'Beige / White Trim');

// Pale and muted objects can have nearly identical luminance to gray marble.
// The detector should consider chroma and connected size, not only brightness.
const grayBg=[189,190,197];
const primaryColors=[
 [[38,40,42],'Black'],
 [[191,161,119],'Beige'],
 [[108,92,77],'Dark Beige'],
 [[209,178,183],'Baby Pink'],
 [[141,112,101],'Beige'],
 [[76,56,55],'Brown']
];
const {bootPixelSuggestion}=await import('./photo-color-suggestions.mjs');
function studioBoot(body,trim=body){
 const width=112,height=84,rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const px=x/width,py=y/height;
  const shaft=((px>.29&&px<.47)||(px>.49&&px<.67))&&py>.06&&py<.70;
  const toes=(px>.39&&px<.59&&py>.69&&py<.85)||(px>.60&&px<.75&&py>.60&&py<.75);
  const c=toes?trim:shaft?body:grayBg;
  rgba.set([...c,255],(y*width+x)*4);
 }
 return [rgba,width,height];
}
for(const [rgb,expected] of primaryColors){
 a.equal(pixelSuggestion(...studioBoot(rgb))?.name,expected);
 a.equal(bootPixelSuggestion(...studioBoot(rgb))?.name,expected);
}
a.equal(bootPixelSuggestion(...studioBoot([38,40,42],[220,216,213]))?.name,'Black / White');
a.equal(bootPixelSuggestion(...studioBoot([76,56,55],[30,30,32]))?.name,'Brown / Black');
a.equal(bootPixelSuggestion(...studioBoot(grayBg))?.name,undefined);
console.log('Exact printed trim/logo/khaki colorways and pale foreground boot colors passed.');

// Exact handbag labels, including OCR layouts without a readable COLOR header.
for(const [label,expected] of [['BROWN / CLASSIC MONOGRAM','Brown / Classic Monogram'],['OFF-WHITE / DAMIER AZUR','Off-White / Damier Azur'],['WHITE / MULTICOLOR MONOGRAM','White / Multicolor Monogram']]){
 a.equal(labelSuggestion('LOUIS VUITTON\n20 CM | '+label+'\nSIZE: 20 CM')?.name,expected);
 a.equal(labelSuggestion('COLOR:\nSIZE:\n20 CM\n'+label)?.name,expected);
}
console.log('Exact 20 cm handbag printed colorways passed.');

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

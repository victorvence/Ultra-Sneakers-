// Shared, device-independent decision logic for the primary product photo.
export const PHOTO_SWIPE_THRESHOLD=36;
export const PHOTO_SWIPE_RATIO=1.25;
const point=(dx,dy)=>Number.isFinite(dx)&&Number.isFinite(dy);
export function horizontalGesture(dx,dy,threshold=12){
  return point(dx,dy)&&Math.abs(dx)>=threshold&&Math.abs(dx)>Math.abs(dy)*PHOTO_SWIPE_RATIO;
}
// Negative horizontal displacement is the next photo; a rightward swipe goes back.
export function photoSwipeDirection(dx,dy){
  if(!horizontalGesture(dx,dy,PHOTO_SWIPE_THRESHOLD))return 0;
  return dx<0?1:-1;
}
export function movedFromTap(dx,dy,threshold=10){
  return point(dx,dy)&&Math.hypot(dx,dy)>threshold;
}
export function boundedPhotoIndex(index,count){
  if(!Number.isFinite(count)||count<1)return 0;
  return Math.max(0,Math.min(Math.floor(count)-1,Number.isFinite(index)?Math.trunc(index):0));
}

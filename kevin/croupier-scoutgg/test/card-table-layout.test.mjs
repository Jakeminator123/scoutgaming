import test from 'node:test';
import assert from 'node:assert/strict';
import { DEAL_CONTACT, DEAL_FPS, SLIDE_SECONDS, FELT_DEPTH, FELT_TURN, cardPose, feltMatrix, splitHandAnchor } from '../public/card-table-layout.js';
import { dealer } from '../public/dealers.js';
import { firstFaceTime, faceAtTime, faceTriangles, GRID, triangleMatrices } from '../public/card-face-projection.js';
import { CARD_FACE_TRACKS } from '../public/card-face-tracks.js';

const anchor = { cx: 540, cy: 1115 };
const pose = (index, count, time, incomingIndex = count - 1) => cardPose({ index, count, anchor, time, incomingIndex, contact: DEAL_CONTACT[4].contact });

test('first card slides diagonally up-left from contact; landing and scale stay fixed', () => {
  const t=DEAL_CONTACT[4].contact;
  assert.deepEqual(pose(0,2,0),anchorPose());
  assert.deepEqual(pose(0,2,t),anchorPose());
  const mid=pose(0,2,t+SLIDE_SECONDS/2);
  assert.ok(mid.x<540 && mid.x>510);assert.ok(mid.y<1115 && mid.y>1089);
  assert.deepEqual(pose(0,2,t+SLIDE_SECONDS),{x:510,y:1089});
  assert.deepEqual(pose(1,2,t+.1),anchorPose());
});
function anchorPose(){return {x:540,y:1115};}

test('dealer cards stay below her hands and above player seats, through every contact frame',()=>{
  const anchor={cx:540,cy:895},contact=DEAL_CONTACT.dealer.contact;
  // Stress beyond ordinary dealer hands; bound the complete 63 x 85 card.
  for(let count=1;count<=22;count++)for(let frame=0;frame<=75;frame++) {
    const time=frame/24;
    for(let index=0;index<count;index++) {
      const p=cardPose({index,count,anchor,seat:'dealer',incomingIndex:count-1,time,contact});
      assert.ok(p.x-31.5>=328.5 && p.x+31.5<=571.5);
      assert.equal(p.y-42.5,852.5);assert.equal(p.y+42.5,937.5);
      if(index===count-1)assert.deepEqual(p,{x:540,y:895});
      else if(time<=contact)assert.deepEqual(p,cardPose({index,count:count-1,anchor,seat:'dealer'}));
      else if(time>=contact+SLIDE_SECONDS)assert.ok(Math.abs(p.x-cardPose({index,count,anchor,seat:'dealer'}).x)<1e-6);
    }
  }
});

test('long diagonal hands remain within their seat and never cross neighboring hands',()=>{
  const seats=[110,253,396,540,684,827,970];
  for(let count=2;count<=12;count++){
    let previousRight=0;
    for(const cx of seats){
      const cards=Array.from({length:count},(_,index)=>cardPose({index,count,anchor:{cx,cy:1115}}));
      const left=Math.min(...cards.map(c=>c.x))-31.5;
      const right=Math.max(...cards.map(c=>c.x))+31.5;
      assert.ok(left>previousRight+10);assert.ok(right<1080);
      assert.ok(Math.min(...cards.map(c=>c.y))>=1005);
      assert.deepEqual(cards.at(-1),{x:cx,y:1115});
      previousRight=right;
    }
  }
});

test('subsequent cards continue from the preceding layout without a reveal jump',()=>{
  const t=DEAL_CONTACT[4].contact;
  for(let count=3;count<=12;count++)for(let index=0;index<count-1;index++){
    const previous=cardPose({index,count:count-1,anchor});
    assert.deepEqual(pose(index,count,t),previous);
    const final=pose(index,count,t+1),rest=cardPose({index,count,anchor});
    assert.ok(Math.abs(final.x-rest.x)<1e-6 && Math.abs(final.y-rest.y)<1e-6);
    assert.ok(pose(index,count,t+.1).y<=previous.y);
    assert.ok(pose(index,count,t+.1).x<=previous.x);
  }
});

test('pause, seek and repeated callbacks do not accumulate movement',()=>{
  const t=DEAL_CONTACT[4].contact+.15,before=pose(0,3,t);
  for(let i=0;i<30;i++)assert.deepEqual(pose(0,3,t),before);
  pose(0,3,t+.4);assert.deepEqual(pose(0,3,t),before);
});

test('already projected source dimensions do not receive perspective twice',()=>{
  // a filmed dealer's props are measured in the video: no second perspective (FELT_DEPTH 1); a dealer whose cards lie flat
  // (dealers.js feltDepth/cardScale, Kevin 21 Nov: Paow, Astrid 2.0, the local ones) gets exactly its own depth and scale
  assert.equal(FELT_DEPTH,1);
  const d=dealer.feltDepth??FELT_DEPTH,k=dealer.cardScale??1;
  assert.deepEqual(feltMatrix(),[k,0,0,k*d,0,0]);
});

// Kevin 23 Nov ("så korten sitter perfekt i bordet", his screenshot 15.21.04 measured card by card): the cards on his example
// lean their long sides 23-41 degrees AND are turned a little, their short edges sloping 4-12 degrees (8 on average) the
// other way round the clock: a card at the left leans right and its edges fall to the right.
test('a card that leans toward the dealer is also turned a little, as on a real table: its short edges slope 8-9 degrees at boxes 1 and 7',()=>{
  const d=dealer.feltDepth??FELT_DEPTH,k=dealer.cardScale??1,lean=Math.tan(30*Math.PI/180),deg=r=>r*180/Math.PI;
  assert.ok(FELT_TURN>0&&FELT_TURN<1,'part of the lean is a turn, the rest the table\'s perspective');
  for(const s of [-lean,lean,-lean/2,lean/3]){
    const [a,b,c,e]=feltMatrix(s);
    assert.ok(Math.abs(c/e-s)<1e-9,'the long sides lean exactly as the box asks');
    assert.ok(Math.sign(b)===-Math.sign(s),'a box on the left leans right and its short edges fall to the right');
    assert.ok(Math.abs(a*e-b*c-k*k*d)<1e-9,'the card keeps its area: turned, not stretched');
  }
  const outer=Math.tan(33*Math.PI/180),[a,b]=feltMatrix(-outer),slope=deg(Math.atan2(b,a));
  if(d>.5&&d<.6)assert.ok(slope>8&&slope<9.5,`short edges slope ${slope.toFixed(1)} degrees at the 33 of boxes 1 and 7 (his example: 8 on average)`);
  assert.ok(slope<12,'never as skewed as a full turn (22 Nov: "för sneda")');
  if(d<1)assert.ok(Math.abs(d-.535)<1e-9,'as flat as the cards on his example: a straight card 1.37 times as wide as high');
  assert.deepEqual(feltMatrix(lean,0),[k,0,k*d*lean,k*d,0,0]);   // no turn: the lean alone
});

test('split lanes retain the landing and stay separate from neighboring seats, including four hands',()=>{
  const seats=[110,253,396,540,684,827,970];
  for(const splitCount of [2,3,4])for(const count of [2,4,8,12]) {
    let previousRight=0;
    for(const cx of seats) {
      const lanes=Array.from({length:splitCount},(_,slot)=> {
        const a=splitHandAnchor({cx,cy:1115},slot);
        const poses=Array.from({length:count},(_,index)=>cardPose({index,count,anchor:a,splitCount}));
        return {left:a.cx-31.5,right:a.cx+31.5,top:Math.min(...poses.map(p=>p.y))-42.5,bottom:a.cy+42.5};
      });
      assert.ok(Math.min(...lanes.map(l=>l.left))>previousRight+5);
      assert.ok(Math.max(...lanes.map(l=>l.right))<1080);
      for(let i=0;i<lanes.length;i++)for(let j=i+1;j<lanes.length;j++) {
        const a=lanes[i],b=lanes[j];
        assert.ok(a.right<b.left || b.right<a.left || a.bottom<b.top || b.bottom<a.top);
      }
      assert.deepEqual(splitHandAnchor({cx,cy:1115},0),{cx,cy:1115});
      previousRight=Math.max(...lanes.map(l=>l.right));
    }
  }
});

// Emil 10 Nov: the classic Astrid's own face tracks (card-face-tracks.js) are no longer played; the ready dealers' tracks
// start at their first white frame too (ready-dealer.test.mjs, 'every card he deals or turns follows its planar track').

test('the corner-pin mesh hits all four measured corners and its triangles meet without seams',()=>{
  const w=63,h=85,local=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
  const at=(m,[x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
  for(const track of Object.values(CARD_FACE_TRACKS))for(const f of track.frames){
    const matrices=triangleMatrices(f.q,w,h),triangles=faceTriangles(w,h),seen=new Map();
    assert.equal(matrices.length,2*GRID*GRID);
    triangles.forEach((t,i)=>t.forEach(p=>{
      const q=at(matrices[i],p),key=p.join(),j=local.findIndex(c=>c.join()===key);
      if(j>=0)assert.ok(Math.hypot(q[0]-f.q[j][0],q[1]-f.q[j][1])<1e-6);
      if(seen.has(key))assert.ok(Math.hypot(q[0]-seen.get(key)[0],q[1]-seen.get(key)[1])<1e-6);else seen.set(key,q);
    }));
  }
});

test('a card held in perspective is pinned by its homography, not bent along one diagonal',()=>{
  const w=78,h=106,q=[[-30,-40],[30,-40],[45,55],[-45,55]];   // a trapezoid: the top edge is further away
  const m=triangleMatrices(q,w,h),mid=faceTriangles(w,h).findIndex(t=>t[0][0]<0&&t[2][0]>0&&t[0][1]<0&&t[2][1]>0);
  // The card's centre (0,0 local) lies where the quad's diagonals cross, (0,-2); two affine triangles put it at (7.5,7.5).
  assert.ok(Math.hypot(m[mid][4],m[mid][5]+2)<1.5,`centre at ${m[mid][4]},${m[mid][5]}`);
  assert.ok(Math.hypot(m[mid][4]-7.5,m[mid][5]-7.5)>8);
});

// In these measured frames the hand occludes the corner, but the card's top
// edge stays essentially fixed. A thumb notch must not yank the printed face.
test('dealer thumb occlusion does not become a jumping card corner',()=>{
  const track=CARD_FACE_TRACKS.dealer;
  const frames=track.frames.slice(43-track.firstFrame,49-track.firstFrame);
  const right=frames.map(f=>f.q[1][0]);
  assert.ok(Math.max(...right)-Math.min(...right)<3);
  for(let i=1;i<frames.length;i++)for(let corner=0;corner<4;corner++){
    assert.ok(Math.hypot(...[0,1].map(d=>frames[i].q[corner][d]-frames[i-1].q[corner][d]))<3);
  }
});

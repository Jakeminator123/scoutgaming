import test from 'node:test';import assert from 'node:assert/strict';
import {payoutStack,chipSide} from '../public/table-boxes.js';
test('payout chips use wager units and bound visible height',()=>{
 assert.deepEqual(payoutStack(5,15),{unit:5,count:3,layers:[5,5,5]});
 assert.equal(payoutStack(5,130).count,26);assert.equal(payoutStack(5,505).count,101);assert.equal(payoutStack(5,505).layers.length,12);
 assert.deepEqual(payoutStack(5,12.5).layers,[5,5,2.5]);assert.equal(payoutStack(500,13000).unit,500);
 for(const [s,r] of [[0,10],[5,0],[5,5],[-5,10],[Infinity,10],[5,Infinity]])assert.equal(payoutStack(s,r),null);
});
// Kevin 24 Nov: "i won a sidebet the stack looks just black add the texture of chips stacked on top each other"
test('a chip in a stack shows its side: a band under its top, with edge spots turned per chip',()=>{
 const s=chipSide(23,15,2.8,0);
 assert.equal(s.lip,'M-23 0A23 15 0 0 0 23 0');                              // the front half of the top's ellipse
 assert.equal(s.band,'M-23 0A23 15 0 0 0 23 0V2.8A23 15 0 0 1 -23 2.8Z');    // down the chip's thickness and back along the same arc
 assert.equal(s.spots.split('M').length-1,3);                                // six spots 60 degrees apart: three face the player
 // every spot lies on the side: between the top's front arc and the same arc 2.8 lower, never behind the chip or outside it
 for(const rot of [0,8,21,34,47,55,123.5,-70]){
  const text=chipSide(23,15,2.8,rot).spots,pts=[...text.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m=>[Number(m[1]),Number(m[2])]);
  assert.ok(pts.length>=12,`${rot}: ${pts.length} points`);
  for(const [x,y] of pts){const arc=15*Math.sqrt(Math.max(0,1-(x/23)**2));assert.ok(Math.abs(x)<=23.01&&y>=arc-.08&&y<=arc+2.88,`${rot}: ${x},${y}`);}
 }
 assert.notEqual(chipSide(23,15,2.8,0).spots,chipSide(23,15,2.8,47).spots);   // neighbours in a stack are not turned alike (the stack turns chip i by i*47 + value*13)
 assert.equal(chipSide(41,25,3.6,1394).spots,chipSide(41,25,3.6,1394).spots); // and the same chip is drawn the same way every time
});

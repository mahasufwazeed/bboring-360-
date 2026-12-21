/**
 * Same generalized projection as the WebGL fragment shader. Shared with Node tests.
 * Screen coordinates are CSS pixels, yaw points right, pitch points up.
 */
export const TOUR_PROJECTION_JS = String.raw`
function tourProject(yaw, pitch, state, w, h) {
  var rad = Math.PI / 180, a = yaw * rad, b = pitch * rad,
      cy = Math.cos(state.yaw * rad), sy = Math.sin(state.yaw * rad),
      cp = Math.cos(state.pitch * rad), sp = Math.sin(state.pitch * rad);
  var x = Math.sin(a) * Math.cos(b), y = Math.sin(b), z = Math.cos(a) * Math.cos(b);
  var px = x * cy - z * sy, pz = x * sy + z * cy;
  var dy = y * cp - pz * sp, dz = y * sp + pz * cp;
  var k = Math.max(0, Math.min(1, state.stereo)), denom = dz + k;
  if (denom <= 1e-8) return null;
  var scale = Math.tan(state.hfov * rad / (2 * (1 + k))), aspect = Math.max(0.25,w/h);
  var sx = (px / denom / scale + 1) * w / 2;
  var sy2 = (1 - dy / denom / scale * aspect) * h / 2;
  return { x: sx, y: sy2 };
}
function tourUnproject(x, y, state, w, h) {
  var rad = Math.PI / 180, k = Math.max(0,Math.min(1,state.stereo));
  var scale = Math.tan(state.hfov * rad / (2 * (1 + k)));
  var px = (x/w*2-1)*scale, py = (1-y/h*2)*scale/Math.max(0.25,w/h);
  var s2 = px*px+py*py, t = (k+Math.sqrt(Math.max(0,1+(1-k*k)*s2)))/(1+s2);
  var dx=t*px, dy=t*py, dz=t-k, p=state.pitch*rad, a=state.yaw*rad;
  var yy=dy*Math.cos(p)+dz*Math.sin(p), zz=-dy*Math.sin(p)+dz*Math.cos(p);
  var xx=dx*Math.cos(a)+zz*Math.sin(a), wz=-dx*Math.sin(a)+zz*Math.cos(a);
  return {yawDeg:Math.atan2(xx,wz)/rad, pitchDeg:Math.asin(Math.max(-1,Math.min(1,yy/Math.hypot(xx,yy,wz))))/rad};
}
`;

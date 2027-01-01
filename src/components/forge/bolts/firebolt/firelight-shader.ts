// Fire lives in the colour channels, even without bloom. The outside edge is
// transparent burnt red, the hottest part pale gold. No additive layers.
export const fireVertex = /* glsl */ `
  attribute vec4 effect;
  varying vec2 p;
  varying vec4 fx;
  void main() {
    p = uv;
    fx = effect;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`

export const fireFragment = /* glsl */ `
  varying vec2 p;
  varying vec4 fx;

  float hash(vec2 q) {
    vec3 a = fract(q.xyx * vec3(.1031, .1030, .0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.x + a.y) * a.z);
  }
  float noise(vec2 q) {
    vec2 i = floor(q), f = fract(q);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float billow(vec2 q) {
    mat2 m = mat2(1.6,1.2,-1.2,1.6);
    return noise(q)*.56 + noise(m*q)*.29 + noise(m*m*q)*.15;
  }
  vec3 heat(float v) {
    vec3 c = mix(vec3(.21,.006,.009),vec3(.96,.074,.006),smoothstep(.0,.32,v));
    c = mix(c,vec3(1.,.42,.012),smoothstep(.32,.68,v));
    return mix(c,vec3(1.,.88,.34),smoothstep(.65,1.,v));
  }
  // Distance between the two closest cells vanishes along their shared
  // edge. Warp the stone just once so the cracks never swim as they cool.
  float fissure(vec2 q) {
    vec2 cell=floor(q), f=fract(q);
    vec2 nearest=vec2(8.);
    for(int y=-1; y<=1; y++) for(int x=-1; x<=1; x++) {
      vec2 k=vec2(float(x),float(y));
      vec2 d=k+.13+.74*vec2(hash(cell+k),hash(cell+k+37.))-f;
      float r=dot(d,d);
      nearest=vec2(min(nearest.x,r),min(nearest.y,max(nearest.x,r)));
    }
    return nearest.y-nearest.x;
  }
  void main() {
    float kind=fx.x, t=fx.y, style=fx.z, a=fx.w;
    float r=length(p);
    float v=0.;
    vec3 coal=vec3(0.);
    if (kind < .5) {
      // Hot knot. Curl the outer skin around the still centre.
      float k=3.*r-t*5.;
      vec2 q=mat2(cos(k),sin(k),-sin(k),cos(k))*p;
      float f=billow(q*5.+t);
      float rim=.55-r+(f-.5)*.49;
      v=.27+rim*1.65+.24*f;
      a*=max(smoothstep(-.05,.05,rim),.8*pow(max(0.,1.-r),2.));
    } else if (kind < 1.5) {
      // Torn wake, from the tail at -1 to the head at +1.
      float x=p.x*.5+.5;
      float s=sin(10.*x+13.*t);
      float bend=p.y+.15*s*(1.-x);
      vec2 q=vec2(5.*x+t*10.,3.*bend);
      float n=billow(q+1.4*billow(q*.75));
      float shape=abs(bend);
      if(style>1.5) shape=abs(abs(bend)-.64*(1.-x)*(.6+.4*sin(4.*x)));
      float edge=(.1+.36*x)*sin(2.42*x)+.82*(n-.5)-shape;
      float lick=noise(q*vec2(1.7,4.)+3.*n);
      v=.1+x*.49+edge*.61+.1*s+.32*(lick-.5);
      a*=smoothstep(-.1,.08,edge)*smoothstep(.0,.38,x);
    } else if (kind < 2.5) {
      // Fractured, expanding front. Its centre opens in the first few frames.
      float n=billow(p*4.6-t*2.);
      float phi=atan(p.y,p.x+.00001);
      float reach=r+.25*(n-.5)+.055*sin(7.*phi+t*2.);
      float band=abs(reach-.64);
      float width=.23-.18*t;
      float filaments=billow(vec2(12.*r-t*6.,8.*phi));
      v=.28+.64*(1.-band/width)+.52*(filaments-.5)-.28*t;
      a*=smoothstep(-.04,.04,width-band+.34*(filaments-.55))*smoothstep(.36,.6,r)*(1.-smoothstep(.85,1.,r));
    } else if (kind < 3.5) {
      // Char and a branching web of cooling seams. Stationary noise keeps
      // the pattern fixed on the stone while the heat retreats inwards.
      float n=billow(p*5.);
      float grain=noise(p*65.);
      float edge=r+.49*(n-.5)+.12*(grain-.5);
      float crack=fissure(p*3.1+.44*vec2(n,billow(p*9.))+.065*grain);
      float hot=1.-smoothstep(.04,1.29,t+.82*r-.5*n);
      float seam=1.-smoothstep(.012,.036+.056*hot,crack);
      float ash=.002+.009*n*n+.012*grain*grain;
      coal=vec3(ash*.93,ash,ash*1.1)*(.35+.65*smoothstep(.02,.16,crack));
      coal+=heat(.18+.82*hot)*hot*(seam+.085*exp(-13.*crack));
      a*=(1.-smoothstep(.52,.92,edge))*(1.-smoothstep(.83,1.,r))*(.98-.17*grain);
    } else if (kind < 4.5) {
      // A tapered shaving, a spark or a tongue of flame.
      float d=abs(p.y+.32*sin(4.*p.x+t)*style);
      v=.58+.33*p.x+.16*(1.-d);
      a*=smoothstep(0.,.24,(1.-p.x*p.x)*(.6+.35*p.x)-d);
    } else {
      v=.37+.3*(1.-r);
      a*=pow(max(0.,1.-r),2.4);
    }
    gl_FragColor=vec4(kind>2.5 && kind<3.5 ? coal : heat(v),a);
    #include <colorspace_fragment>
  }
`

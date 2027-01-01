// The same program draws the prism batch, a moving avatar's frost and its breath.
// On the avatar the surface has regular 0..1 UVs and a per-body clock.
export const prismVertex = /* glsl */ `
  attribute vec4 effect;
  uniform vec4 body;
  varying vec2 p;
  varying vec4 fx;
  void main() {
    fx = body.x > 0. ? body : effect;
    p = body.x > 0. ? uv * 2. - 1. : uv;
    vec4 view = modelViewMatrix * vec4(position,1.);
    if (body.x > 7.5) {
      // Breath drifts up and away from the face. The puff faces the eye.
      float u = fract(body.y * .83);
      view = modelViewMatrix * vec4(0.,0.,.09+.47*u,1.);
      view.xy += p * vec2(.38,.21) * (.5+u) + vec2(.16,.22)*u;
    }
    gl_Position = projectionMatrix * view;
  }
`

export const prismFragment = /* glsl */ `
  varying vec2 p;
  varying vec4 fx;
  float hash(vec2 q){
    vec3 a=fract(q.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float noise(vec2 q){
    vec2 i=floor(q), f=fract(q);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float fog(vec2 q){
    return .6*noise(q)+.3*noise(q*2.7)+.1*noise(q*6.4);
  }
  // Facets share hairline seams. Offset the light edge to one side of the
  // dark fracture so it still reads on pale stone in daylight.
  vec3 ice(vec2 q){
    vec2 k=floor(q), u=fract(q);
    vec2 d=vec2(8.);
    float tint=0.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
      vec2 i=vec2(float(x),float(y)), key=k+i;
      float c=hash(key);
      vec2 offset=i+.17+.66*vec2(c,hash(key+9.))-u;
      float r=dot(offset,offset);
      if(r<d.x) tint=c;
      d=vec2(min(r,d.x),min(d.y,max(r,d.x)));
    }
    float seam=d.y-d.x;
    return vec3(tint,1.-smoothstep(.012,.065,seam),1.-smoothstep(.0,.075,abs(seam-.09)));
  }
  void main(){
    float k=fx.x, t=fx.y, style=fx.z, a=fx.w;
    float r=length(p);
    vec3 deep=vec3(.012,.084,.24), blue=vec3(.05,.56,.94), pale=vec3(.72,1.,1.);
    vec3 c=blue;
    if(k<.5){
      // A long cut prism, with one dark face and a fine glint.
      float w=min(1.,min((p.x+1.)*2.5,(1.-p.x)*.94));
      float side=p.y/max(w,.001);
      float edge=abs(side);
      float shine=abs(side-.18+.32*p.x);
      c=mix(deep,blue,.25+.7*step(0.,side+.25*p.x));
      c=mix(c,pale,max(.72*smoothstep(.57,.98,edge),1.-smoothstep(.02,.2,shine)));
      c=mix(c,pale,.82*smoothstep(.02,.91,p.x));
      a*=1.-smoothstep(.82,1.,edge);
    }else if(k<1.5 || k>7.5){
      float breath=fract(.83*t);
      float n=fog(p*3.+vec2(t,-t)+fog(3.6*p-t));
      c=mix(vec3(.22,.57,.83),pale,n);
      a*=smoothstep(.02,.65,1.-r+.75*(n-.56))*n*(1.-smoothstep(.72,1.,r));
      if(k>7.5) a*=sin(breath*3.14159);
    }else if(k<2.5 || k>6.5){
      bool shell=k>6.5;
      float n=fog(p*6.);
      vec3 cell=ice(p*(shell?vec2(5.,3.8):vec2(3.5))+.21*n);
      float edge=shell ? p.y*.5+.5 : r;
      float extent=shell?min(style,.67+.24*cell.x+.14*noise(vec2(p.x*19.,1.))):clamp(t*3.8,0.,1.);
      float frost=1.-smoothstep(extent-.18,extent+.08,edge+.31*(n-.5));
      c=mix(deep,blue,.18+.63*cell.x);
      c=mix(c,deep*.27,cell.z);
      c=mix(c,pale,max(cell.y,.72*smoothstep(.52,.9,n)));
      a*=frost*(.36+.56*max(cell.y,cell.z)+.23*n);
      if(shell) a*=gl_FrontFacing?.86:.33;
      else a*=1.-smoothstep(.75,1.,r);
    }else if(k<3.5){
      float along=p.x*.5+.5;
      float edge=1.-along-abs(p.y);
      if(edge<0.) discard;
      float shine=pow(max(0.,1.-abs(t-.81)*9.),3.);
      c=mix(deep,blue,clamp(t*t*1.35+.12*style,0.,1.));
      c=mix(c,pale,.18+.63*shine+.16*along);
      c=mix(c,pale,max(.92*(1.-smoothstep(.0,.043,edge)),.7*(1.-smoothstep(.0,.028,along))));
      c=mix(c,pale,.73*smoothstep(.55,1.,along));
    }else{
      c=mix(blue,pale,.9);
      a*=pow(max(0.,1.-r),1.6);
    }
    gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
  }
`

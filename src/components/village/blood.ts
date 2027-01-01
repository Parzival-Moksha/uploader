import * as THREE from 'three'

/** One 100 HP knockout should still be generous, even in five-point
 * installments. More damage gives a wider jet with a heavier tail. */
export function sprayFor(amount: number, lethal: boolean) {
  const damage = Number.isFinite(amount) ? Math.min(50, Math.max(0, amount)) : 0
  const strength = Math.sqrt(damage / 25)
  return {
    count: (lethal ? 240 : damage > 0 ? 16 : 0) + Math.round(damage * (lethal ? 1.65 : 3.4)),
    radius: .009 + .004 * strength,
    extra: .005 + .029 * strength + (lethal ? .015 : 0),
    speed: 2.8 + 4.7 * strength + (lethal ? 1.8 : 0),
    spread: .64 + 1.05 * strength + (lethal ? .42 : 0),
    mist: .135 + .29 * strength + (lethal ? .24 : 0),
    stain: .09 + .34 * strength + (lethal ? .38 : 0),
  }
}

// Drops, contact prints, spreading pools and atomized spray share a program.
// The palette is in linear light. Only a narrow wet reflection takes sky
// light, keeping the red pigment legible under blue evening illumination.
export function bloodMaterial(kind: 'jet' | 'stain' | 'pool' | 'mist') {
  const ground = kind === 'pool' || kind === 'stain'
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      kind: { value: { jet: 0, stain: 1, pool: 2, mist: 3 }[kind] },
      age: { value: 0 },
    },
    transparent: true, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide, polygonOffset: ground,
    polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 p;
      varying float seed;
      varying vec3 eye;
      void main(){
        p = uv * 2. - 1.;
        vec4 local = vec4(position,1.);
        seed = 0.;
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
          seed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99,51.72)))*563.13);
        #endif
        vec4 world = modelMatrix * local;
        eye = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float kind;
      uniform float age;
      varying vec2 p;
      varying float seed;
      varying vec3 eye;
      float hash(vec2 q){
        vec3 a = fract(q.xyx * vec3(.1031,.103,.0973));
        a += dot(a,a.yzx + 33.33);
        return fract((a.x + a.y) * a.z);
      }
      float noise(vec2 q){
        vec2 i=floor(q), f=fract(q);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      float grain(vec2 q){
        return .59*noise(q)+.29*noise(2.6*q)+.12*noise(6.7*q);
      }
      void main(){
        vec3 dark=vec3(.048,.0004,.0008);
        vec3 red=vec3(.47,.0028,.0031);
        vec3 glint=vec3(.96,.58,.46);
        float a=1.;
        vec3 c=red;
        float r=length(p);
        if(kind<.5){
          // Liquid head, drawn-out tail, and a bead detaching at its tip.
          float x=p.x+.055*sin(6.*p.y);
          float w=.14+.74*smoothstep(-.86,.42,p.y);
          float d=length(vec2(x/w,(p.y-.04)*1.12));
          float bead=length(vec2(p.x*3.6,(p.y+.895)*11.));
          a=1.-smoothstep(.85,1.,min(d,bead));
          c=mix(dark,red,.16+.78*smoothstep(-.8,.85,p.y)+.11*p.x);
          c=mix(c,dark,.72*smoothstep(.57,.98,d));
          float highlight=length(vec2((x+.33)*6.,(p.y-.38)*2.8));
          c+=glint*(.61*exp(-highlight*highlight)+.08*exp(-21.*abs(x+.095)));
        }else if(kind<2.5){
          bool pool=kind>1.5;
          vec2 q=p+seed*9.;
          float n=grain(q*(pool?4.5:3.1));
          float angle=atan(p.y,p.x+.00001);
          float jets=pow(noise(vec2(19.*angle,seed*43.)),5.);
          float d=r+.62*(n-.5)-(pool?.055:.24)*jets;
          float width=pool?.69:.47;
          float fill=1.-smoothstep(width-.02,width+.014,d);
          vec2 dots=p*11.+seed*19.;
          float radius=.037+.26*pow(hash(floor(dots)),3.);
          float fleck=1.-smoothstep(radius,radius+.053,length(fract(dots)-.5));
          a=max(fill,fleck*smoothstep(.47,.65,n))*(1.-smoothstep(.83,1.,r));
          float edge=1.-smoothstep(0.,.11,abs(d-width));
          c=mix(dark,red,.11+.21*n+.27*edge);
          float wet=grain(q*vec2(7.,21.)+normalize(eye).xz);
          float shine=smoothstep(.68,.89,wet);
          c+=glint*((pool?.28:.12)*shine+edge*.18*smoothstep(.55,.78,n));
          a*=.97;
        }else{
          float n=grain(p*3.5+vec2(1.7,-2.5)*age);
          float veil=smoothstep(.07,.82,.83-r+1.23*(n-.5));
          float fine=smoothstep(.83,.96,noise(p*68.));
          a=(veil*.71+fine*.56)*(1.-smoothstep(.53,1.,r))*(1.-age);
          c=mix(dark,red,.36+.69*n);
        }
        if(a<.006) discard;
        gl_FragColor=vec4(c,a);
        #include <colorspace_fragment>
      }
    `,
  })
  mat.forceSinglePass = true
  return mat
}

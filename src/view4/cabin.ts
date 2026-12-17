import * as T from 'three4';
import type { Actors } from '../site/actors/actors.ts';

// A generic passenger-car interior, attached to the hidden vehicle. The view
// can pan independently of the wheel, dash and windscreen pillars.
export function cabin(scene: T.Scene, actors: Actors) {
  const interior = new T.Group();
  scene.add(interior);
  const rubber = new T.MeshStandardMaterial({ color: 0x17181b, roughness: 0.74 });
  const dash = new T.MeshStandardMaterial({ color: 0x242328, roughness: 0.82 });
  const metal = new T.MeshStandardMaterial({ color: 0x65656a, roughness: 0.35, metalness: 0.72 });
  const paint = new T.MeshStandardMaterial({ roughness: 0.24, metalness: 0.4 });
  const hood = new T.Mesh(new T.SphereGeometry(1, 48, 24), paint);
  hood.position.set(0.36, -0.61, -1.31);
  hood.scale.set(0.91, 0.2, 0.77);
  interior.add(hood);
  function block(x: number, y: number, z: number, w: number, h: number, d: number, m: T.Material) {
    const obj = new T.Mesh(new T.BoxGeometry(w, h, d), m);
    obj.position.set(x, y, z);
    obj.receiveShadow = true;
    interior.add(obj);
    return obj;
  }
  const top = block(0.36, -0.46, -0.71, 1.86, 0.168, 0.61, dash);
  top.rotation.x = -0.085;
  block(0.36, -0.393, -1.03, 1.8, 0.034, 0.052, rubber);
  block(0.36, -0.38, -0.86, 1.22, 0.012, 0.08, rubber);
  for (let i = 0; i < 8; i++) block(0.36, -0.372, -0.89 + i * 0.01, 1.2, 0.006, 0.003, dash);
  block(0.36, -0.35, -0.414, 1.8, 0.005, 0.006, metal);
  for (const side of [-1, 1]) {
    const pillar = block(0.36 + side * 0.82, -0.052, -0.637, 0.086, 1.08, 0.11, rubber);
    pillar.rotation.set(0.74, 0, -side * 0.15);
  }
  const wheel = new T.Mesh(new T.TorusGeometry(0.184, 0.019, 16, 72), rubber);
  wheel.position.set(0, -0.37, -0.424);
  wheel.rotation.x = -0.31;
  interior.add(wheel);
  const hub = new T.Mesh(new T.CylinderGeometry(0.072, 0.076, 0.053, 32), dash);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const spoke = block(0.113 * Math.cos(a), 0.113 * Math.sin(a), 0, 0.137, 0.037, 0.026, metal);
    spoke.rotation.z = a;
    wheel.add(spoke);
  }
  wheel.add(block(0, 0.184, 0, 0.014, 0.041, 0.041, new T.MeshStandardMaterial({ color: 0xc7b798 })));
  const cluster = new T.Mesh(new T.SphereGeometry(1, 28, 14), rubber);
  cluster.position.set(0, -0.442, -0.64);
  cluster.scale.set(0.253, 0.14, 0.225);
  interior.add(cluster);
  const f = new T.Vector3(),
    u = new T.Vector3();
  return (camera: T.Camera) => {
    const car = actors.hide === null ? null : actors.vehicle(actors.hide);
    interior.visible = car?.type === 'car';
    if (!car || !interior.visible) return;
    f.fromArray(car.forward.toArray());
    u.fromArray(car.up.toArray());
    interior.position.copy(camera.position);
    interior.up.copy(u);
    interior.lookAt(f.negate().add(camera.position));
    paint.color.set(car.colour);
    wheel.rotation.z = 10 * car.steer;
  };
}

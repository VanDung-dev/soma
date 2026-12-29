import { getWasm } from '../../../src/shared/core.ts';

const small = [1280, 800, [0.2, 0.1, 0.5, 0.62]], large = [1920, 1200, [0.3, 0.2, 0.4, 0.496]], tall = [800, 1200, [0.3, 0.1, 0.3, 0.8]];

export async function checkViewportRoundTrip() {
  const { AnatomyViewer } = await getWasm();
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const ids = [...'abcdefghijkl'];
  const vertices = [], indices = [], parts = [], draws = [];
  ids.forEach((id, index) => {
    const left = -0.9 + index * 0.15, right = left + 0.06 + index % 3 * 0.03, top = 0.2 + index % 4 * 0.15;
    for (const [x, y] of [[left, -0.5], [right, -0.5], [right, top], [left, top]]) vertices.push(x, y, 0, 0, 0, 1);
    draws.push([6, indices.length * 4]);
    indices.push(...[0, 1, 2, 0, 2, 3].map(corner => corner + index * 4));
    parts.push({ source_id: id, bounds: { min: [left, -0.5, 0], max: [right, top, 0] }, color: [0.4, 0.2, 0.1, 1], cut_color: [0.4, 0.2, 0.1],
      roughness: 0.6, metallic: 0, specular: 0.04, subsurface: 0, double_sided: true, blend: false, alpha_cutoff: 0, active: true, visible: true });
  });
  const geometry = () => [new Float32Array(vertices), new Uint32Array(indices), JSON.stringify({
    scene: { bounds: { min: [-0.9, -0.5, 0], max: [0.9, 0.65, 0] }, selected: '', parts },
    draws, vertex_count: vertices.length / 6, index_count: indices.length })];
  const measure = (viewer, [, , [left, top, width, height]]) => Array.from(viewer.structure_label_positions(ids),
    (value, index) => index % 2 ? (value - top) / height : (value - left) / width);
  const arrangement = (viewer, size) => {
    const [width, height, frame] = size, points = measure(viewer, size);
    const pixels = points.map((value, index) => (value - points[index % 2]) * (index % 2 ? height * frame[3] : width * frame[2]));
    const extent = Math.max(...pixels.map(Math.abs));
    return pixels.map(value => value / extent);
  };
  const difference = (a, b) => Math.max(...a.map((value, index) => Math.abs(value - b[index])));
  const resize = (viewer, size) => viewer.set_viewport(...size, undefined, false);
  const settle = (viewer, now) => {
    for (let frame = 0; frame < 300; frame++) if (!viewer.render_study_explosion(now += 16)) return now;
    throw Error('Explosion did not finish');
  };
  const viewers = [];
  try {
    const study = AnatomyViewer.background(document.createElement('canvas'));
    viewers.push(study);
    study.appendPrepared(geometry(), 0, false);
    study.configure_explosion([ids]);
    resize(study, small);
    const camera = { target: [0, 0, 0], yaw: 0, pitch: 0, distance: 12, pan: [0.1, -0.05] };
    study.apply_study_scene(ids, { camera, explosion: 100 }, small[2]);
    const saved = measure(study, small), packed = arrangement(study, small);
    for (const size of [large, small, tall, small]) {
      resize(study, size);
      study.finish_explosion();
      if (size !== tall) assert(difference(measure(study, size), saved) < 1e-3, `The saved view must stay in place at ${size[0]}x${size[1]}`);
      assert(difference(arrangement(study, size), packed) < 1e-3, `Study pieces must keep their arrangement at ${size[0]}x${size[1]}`);
    }

    const separate = resized => {
      resize(study, small);
      study.apply_study_scene(ids, undefined, small[2]);
      study.set_study_explosion(1, [], small[2], 0, true, false);
      for (let now = 16; now <= 160; now += 16) study.render_study_explosion(now);
      if (resized) { resize(study, large); study.render_study_explosion(176); resize(study, small); }
      settle(study, 176);
      return measure(study, small);
    };
    const undisturbed = separate(false);
    assert(undisturbed.every(value => value > 0 && value < 1), 'Separation must fit inside the frame');
    assert(difference(separate(true), undisturbed) < 1e-3, 'Resizing during separation must not stop the camera');

    const anatomy = AnatomyViewer.fromPrepared(document.createElement('canvas'), geometry());
    viewers.push(anatomy);
    anatomy.configure_explosion([ids]);
    resize(anatomy, small);
    anatomy.set_study_explosion(1, [], small[2], 0, false, false);
    settle(anatomy, 0);
    const before = measure(anatomy, small), anatomyPacked = arrangement(anatomy, small);
    for (const size of [tall, small]) {
      resize(anatomy, size);
      anatomy.finish_explosion();
      assert(difference(arrangement(anatomy, size), anatomyPacked) < 1e-3, `Anatomy pieces must keep their arrangement at ${size[0]}x${size[1]}`);
    }
    assert(difference(measure(anatomy, small), before) < 1e-3, 'Anatomy pieces must return after the window shrinks');
    anatomy.set_study_explosion(0, [], small[2], 1e6, false, false);
    anatomy.render_study_explosion(1e6);

    anatomy.inspect('reset');
    anatomy.focus_scene(['c'], false, small[2]);
    const focused = anatomy.camera_pose();
    anatomy.inspect('reset');
    anatomy.focus_scene(['c'], false, small[2], 0);
    anatomy.advance_camera(16);
    resize(anatomy, large);
    anatomy.advance_camera(32);
    resize(anatomy, small);
    let now = 32;
    while (now < 5000 && anatomy.advance_camera(now += 16));
    const reached = anatomy.camera_pose();
    assert(difference([...reached.target, reached.distance], [...focused.target, focused.distance]) < 1e-3, 'Resizing must not stop the focus movement');
    return { savedView: true, duringSeparation: true, anatomy: true, focus: true };
  } finally { for (const viewer of viewers) viewer.free(); }
}

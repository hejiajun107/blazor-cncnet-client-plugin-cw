/* CW 首页全息地台（three.js）
   由 CwOverlayHost 按需加载：先加载 Assets/three.min.js，再加载本脚本并调用 start()。
   画布挂在 .stage 里、垫在全屏背景之上、视频框之下（z-index:0），不拦截鼠标，只在主菜单渲染。
   WebGL 不可用时静默放弃，不影响菜单本身。

   组成：六边形蜂巢地面 + 旋转刻度弧环 + 向外扩散的脉冲波 + 竖直数据光柱
        + 浮动线框体 + 中心能量柱 + 上升微粒。全部 additive 混合，叠加在背景上。 */
(function () {
    'use strict';
    if (window.cwHomeScene) return;

    var renderer = null;
    var scene = null;
    var camera = null;
    var root = null;
    var canvasEl = null;
    var running = false;
    var last = 0;
    var mouseX = 0;
    var mouseY = 0;

    var arcs = [];        // 旋转刻度弧环
    var pulses = [];      // 脉冲波
    var pillars = [];     // 竖直光柱分组
    var floaters = [];    // 浮动线框体
    var points = null;    // 上升微粒
    var core = null;      // 中心能量柱

    function onResize() {
        if (!renderer || !camera) return;
        var w = window.innerWidth;
        var h = window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }

    /* 六边形蜂巢贴图：一次绘制后平铺，比方格网更有科幻感 */
    function makeHexTexture() {
        var size = 512;
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var g = c.getContext('2d');
        g.clearRect(0, 0, size, size);
        g.strokeStyle = 'rgba(120,205,255,0.95)';
        g.lineWidth = 2;

        var r = 44;                               // 六边形外接圆半径
        var dx = r * 1.5;                         // 列间距
        var dy = r * Math.sqrt(3);                // 行间距
        for (var col = -1; col < size / dx + 2; col++) {
            for (var row = -1; row < size / dy + 2; row++) {
                var cx = col * dx;
                var cy = row * dy + (col % 2 ? dy / 2 : 0);
                g.beginPath();
                for (var i = 0; i < 6; i++) {
                    var a = (Math.PI / 3) * i;
                    var px = cx + Math.cos(a) * r;
                    var py = cy + Math.sin(a) * r;
                    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
                }
                g.closePath();
                g.stroke();
            }
        }

        var tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(26, 26);
        return tex;
    }

    function build() {
        var canvas = document.createElement('canvas');
        canvas.id = 'cw-home-scene';
        // 必须挂在 .stage 里（垫在视频框之下、菜单面板之下）；
        // 挂到 body 上会被宿主应用根节点的层叠上下文整体盖住。
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;' +
            'mix-blend-mode:screen;opacity:.85';
        canvasEl = canvas;

        renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
        camera.position.set(0, 3.1, 10.5);
        camera.lookAt(0, 0.4, 0);

        root = new THREE.Group();
        root.position.y = -2.1;
        scene.add(root);

        /* 1. 六边形蜂巢地面 */
        var hex = new THREE.Mesh(
            new THREE.PlaneGeometry(70, 70),
            new THREE.MeshBasicMaterial({
                map: makeHexTexture(),
                transparent: true,
                opacity: 0.30,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                side: THREE.DoubleSide
            }));
        hex.rotation.x = -Math.PI / 2;
        root.add(hex);

        /* 2. 同心细环（保留，作为地台骨架） */
        var radii = [1.6, 3.4, 6.0];
        for (var i = 0; i < radii.length; i++) {
            var ring = new THREE.Mesh(
                new THREE.RingGeometry(radii[i], radii[i] + 0.025, 128),
                new THREE.MeshBasicMaterial({
                    color: 0x8fd4ff, transparent: true, opacity: 0.42 - i * 0.08,
                    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
                }));
            ring.rotation.x = -Math.PI / 2;
            root.add(ring);
        }

        /* 3. 旋转刻度弧环：不同半径、不同速度、正反转 */
        var arcDefs = [
            { r: 2.1, w: 0.05, len: 1.9, speed: 0.55, color: 0x9fe0ff, opacity: 0.50 },
            { r: 2.5, w: 0.03, len: 0.8, speed: -0.90, color: 0x6fc4ff, opacity: 0.60 },
            { r: 4.2, w: 0.05, len: 1.2, speed: -0.32, color: 0x8fd4ff, opacity: 0.36 },
            { r: 4.7, w: 0.03, len: 2.6, speed: 0.24, color: 0xb8ecff, opacity: 0.55 },
            { r: 6.9, w: 0.05, len: 0.9, speed: 0.18, color: 0x6fb8e6, opacity: 0.30 },
            { r: 8.6, w: 0.06, len: 1.1, speed: 0.12, color: 0x6fb8e6, opacity: 0.28 },
            { r: 9.8, w: 0.04, len: 2.2, speed: -0.10, color: 0xb8ecff, opacity: 0.42 }
        ];
        for (var a = 0; a < arcDefs.length; a++) {
            var d = arcDefs[a];
            var arc = new THREE.Mesh(
                new THREE.RingGeometry(d.r, d.r + d.w, 96, 1, 0, d.len),
                new THREE.MeshBasicMaterial({
                    color: d.color, transparent: true, opacity: d.opacity,
                    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
                }));
            arc.rotation.x = -Math.PI / 2;
            arc.rotation.z = a * 1.3;
            arc.userData.speed = d.speed;
            root.add(arc);
            arcs.push(arc);
        }

        /* 4. 脉冲波：半径 1 的细环靠 scale 向外扩散，透明度随距离衰减 */
        for (var p = 0; p < 3; p++) {
            var pulse = new THREE.Mesh(
                new THREE.RingGeometry(0.985, 1.0, 128),
                new THREE.MeshBasicMaterial({
                    color: 0xa8e4ff, transparent: true, opacity: 0.5,
                    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
                }));
            pulse.rotation.x = -Math.PI / 2;
            pulse.userData.phase = p / 3;
            root.add(pulse);
            pulses.push(pulse);
        }

        /* 5. 竖直数据光柱：分 3 组，各自闪烁 */
        for (var group = 0; group < 3; group++) {
            var verts = [];
            var count = 16;
            for (var k = 0; k < count; k++) {
                var ang = ((group * count + k) / (count * 3)) * Math.PI * 2 + 0.08;
                var rad = 2.0 + ((group * 7 + k * 13) % 5) * 0.9;
                var hgt = 0.8 + ((k * 5 + group * 3) % 7) * 0.42;
                var x = Math.cos(ang) * rad;
                var z = Math.sin(ang) * rad;
                verts.push(x, 0, z, x, hgt, z);
            }
            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
            var mat = new THREE.LineBasicMaterial({
                color: 0x9fdcff, transparent: true, opacity: 0.5,
                blending: THREE.AdditiveBlending, depthWrite: false
            });
            var lines = new THREE.LineSegments(geo, mat);
            lines.userData.phase = group * 2.1;
            root.add(lines);
            pillars.push(lines);
        }

        /* 6. 浮动线框体：八面体/立方体，缓慢自转 + 上下浮动 */
        var floaterDefs = [
            { geo: new THREE.OctahedronGeometry(0.42), x: -4.6, z: 1.4, y: 1.5, speed: 0.6 },
            { geo: new THREE.BoxGeometry(0.55, 0.55, 0.55), x: 4.4, z: 2.2, y: 2.0, speed: -0.45 },
            { geo: new THREE.OctahedronGeometry(0.32), x: 2.6, z: -3.6, y: 2.6, speed: 0.8 },
            { geo: new THREE.BoxGeometry(0.4, 0.4, 0.4), x: -2.9, z: -3.9, y: 2.2, speed: -0.7 }
        ];
        for (var f = 0; f < floaterDefs.length; f++) {
            var fd = floaterDefs[f];
            var wire = new THREE.LineSegments(
                new THREE.EdgesGeometry(fd.geo),
                new THREE.LineBasicMaterial({
                    color: 0xa8e4ff, transparent: true, opacity: 0.55,
                    blending: THREE.AdditiveBlending, depthWrite: false
                }));
            wire.position.set(fd.x, fd.y, fd.z);
            wire.userData.baseY = fd.y;
            wire.userData.speed = fd.speed;
            wire.userData.phase = f * 1.7;
            root.add(wire);
            floaters.push(wire);
        }

        /* 7. 中心能量柱：外层淡、内层亮 */
        var outer = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 0.55, 5.2, 40, 1, true),
            new THREE.MeshBasicMaterial({
                color: 0x7fd0ff, transparent: true, opacity: 0.07,
                side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
            }));
        outer.position.y = 2.6;
        root.add(outer);

        var inner = new THREE.Mesh(
            new THREE.CylinderGeometry(0.10, 0.10, 5.2, 20, 1, true),
            new THREE.MeshBasicMaterial({
                color: 0xd4f4ff, transparent: true, opacity: 0.42,
                side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
            }));
        inner.position.y = 2.6;
        root.add(inner);

        var baseDisc = new THREE.Mesh(
            new THREE.CircleGeometry(1.5, 64),
            new THREE.MeshBasicMaterial({
                color: 0x8fd4ff, transparent: true, opacity: 0.10,
                side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
            }));
        baseDisc.rotation.x = -Math.PI / 2;
        baseDisc.position.y = 0.01;
        root.add(baseDisc);

        core = { outer: outer, inner: inner, disc: baseDisc };

        /* 8. 上升微粒 */
        var pcount = 260;
        var pos = new Float32Array(pcount * 3);
        for (var q = 0; q < pcount; q++) {
            var pr = 1.0 + Math.random() * 6.4;
            var pt = Math.random() * Math.PI * 2;
            pos[q * 3] = Math.cos(pt) * pr;
            pos[q * 3 + 1] = Math.random() * 4.6;
            pos[q * 3 + 2] = Math.sin(pt) * pr;
        }
        var pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        points = new THREE.Points(pGeo, new THREE.PointsMaterial({
            color: 0xb4e6ff, size: 0.05, transparent: true, opacity: 0.8,
            blending: THREE.AdditiveBlending, depthWrite: false
        }));
        root.add(points);

        onResize();
        window.addEventListener('resize', onResize);
        document.addEventListener('mousemove', function (e) {
            mouseX = (e.clientX / window.innerWidth) * 2 - 1;
            mouseY = (e.clientY / window.innerHeight) * 2 - 1;
        }, { passive: true });
    }

    function frame(now) {
        if (!running) return;
        window.requestAnimationFrame(frame);

        var dt = Math.min((now - last) / 1000, 0.1);
        last = now;
        var t = now / 1000;

        // 只在主菜单渲染；离开主菜单（.stage 不存在）时摘掉画布并空转
        var host = document.querySelector('.stage');
        if (!host || !document.querySelector('.cw-menu')) {
            if (canvasEl.parentElement) canvasEl.parentElement.removeChild(canvasEl);
            renderer.clear();
            return;
        }
        if (canvasEl.parentElement !== host) host.appendChild(canvasEl);

        root.rotation.y += dt * 0.08;

        for (var i = 0; i < arcs.length; i++) {
            arcs[i].rotation.z += dt * arcs[i].userData.speed;
        }

        for (var j = 0; j < pulses.length; j++) {
            var pulse = pulses[j];
            var ph = (t * 0.22 + pulse.userData.phase) % 1;
            var s = 1 + ph * 9;
            pulse.scale.set(s, s, 1);
            pulse.material.opacity = 0.85 * (1 - ph) * (1 - ph);
        }

        for (var k = 0; k < pillars.length; k++) {
            var line = pillars[k];
            line.material.opacity = 0.40 + 0.40 * (0.5 + 0.5 * Math.sin(t * 2.2 + line.userData.phase));
        }

        for (var f = 0; f < floaters.length; f++) {
            var fl = floaters[f];
            fl.rotation.y += dt * fl.userData.speed;
            fl.rotation.x += dt * fl.userData.speed * 0.6;
            fl.position.y = fl.userData.baseY + Math.sin(t * 0.9 + fl.userData.phase) * 0.28;
        }

        core.inner.material.opacity = 0.34 + 0.16 * Math.sin(t * 3.1);
        core.outer.material.opacity = 0.06 + 0.03 * Math.sin(t * 1.7);
        core.disc.material.opacity = 0.09 + 0.05 * Math.sin(t * 2.4);

        var attr = points.geometry.attributes.position;
        for (var q = 0; q < attr.count; q++) {
            var y = attr.getY(q) + dt * 0.42;
            if (y > 4.6) y = 0;
            attr.setY(q, y);
        }
        attr.needsUpdate = true;

        // 镜头轻微跟随鼠标 + 缓慢呼吸
        var targetX = mouseX * 0.9;
        var targetY = 3.1 - mouseY * 0.35 + Math.sin(t / 2.6) * 0.12;
        camera.position.x += (targetX - camera.position.x) * 0.04;
        camera.position.y += (targetY - camera.position.y) * 0.04;
        camera.lookAt(0, 0.4, 0);

        renderer.render(scene, camera);
    }

    function start() {
        if (running) return;
        if (!renderer) {
            try {
                build();
            } catch (err) {
                window.__cwSceneErr = String(err);
                renderer = null;
                return;
            }
        }
        running = true;
        last = window.performance.now();
        window.requestAnimationFrame(frame);
    }

    function stop() {
        running = false;
    }

    window.cwHomeScene = { start: start, stop: stop };
})();

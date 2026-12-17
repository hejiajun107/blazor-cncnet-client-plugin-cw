/* CW UI 覆盖层：主菜单小贴士 + 大版本更新提示。
   由插件宿主以 <script defer> 注入；DOM 挂到 document.body，
   避免受 .hud（transform 包含块）与页面切换影响。 */
(function () {
    'use strict';
    if (window.cwUi) return;

    // 记录最近的 JS/资源加载错误，供插件组件通过 cwUi.lastError() 诊断
    window.addEventListener('error', function (e) {
        var t = e.target;
        if (t && t.tagName === 'SCRIPT')
            window.__cwErr = 'script load failed: ' + (t.src || '');
        else
            window.__cwErr = (e.message || 'error') + ' @' + (e.filename || '') + ':' + (e.lineno || 0);
    }, true);

    var root = null;
    var tipsBox = null;    var tipsText = null;
    var tipsTimer = null;
    var tips = [];
    var tipsIndex = 0;
    var modal = null;

    function ensureRoot() {
        if (root && document.body.contains(root)) return root;
        root = document.getElementById('cw-overlay-root');
        if (!root) {
            root = document.createElement('div');
            root.id = 'cw-overlay-root';
            document.body.appendChild(root);
        }
        return root;
    }

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function stopTips() {
        if (tipsTimer) {
            window.clearInterval(tipsTimer);
            tipsTimer = null;
        }
    }

    function renderTip() {
        if (!tipsText || tips.length === 0) return;
        tipsText.textContent = tips[tipsIndex % tips.length];
        tipsIndex = (tipsIndex + 1) % tips.length;
    }

    function showTips(items, intervalMs) {
        var host = ensureRoot();
        stopTips();
        tips = (items || []).filter(function (t) { return t && String(t).trim().length > 0; });
        if (tips.length === 0) {
            hideTips();
            return;
        }

        if (!tipsBox) {
            tipsBox = document.createElement('div');
            tipsBox.className = 'cw-tips';
            tipsBox.innerHTML = '<span class="cw-tips-ic">◆</span><span class="cw-tips-tx"></span>';
            host.appendChild(tipsBox);
            tipsText = tipsBox.querySelector('.cw-tips-tx');
        }

        tipsIndex = 0;
        tipsBox.style.display = 'flex';
        renderTip();

        var delay = intervalMs > 0 ? intervalMs : 5000;
        if (tips.length > 1) {
            tipsTimer = window.setInterval(renderTip, delay);
        }
    }

    function hideTips() {
        stopTips();
        if (tipsBox) tipsBox.style.display = 'none';
    }

    function closeUpdate() {
        if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
        modal = null;
    }

    function showUpdate(dotnetRef, title, body, url1, url2, dl1Label, dl2Label, backLabel) {
        closeUpdate();
        var host = ensureRoot();
        var urls = [url1 || '', url2 || ''];
        var links = '';

        if (urls[0]) {
            links += '<button type="button" class="cw-upd-link" data-url="0">' + esc(dl1Label || 'Download link 1') + '<span>' + esc(urls[0]) + '</span></button>';
        }
        if (urls[1]) {
            links += '<button type="button" class="cw-upd-link" data-url="1">' + esc(dl2Label || 'Download link 2') + '<span>' + esc(urls[1]) + '</span></button>';
        }

        modal = document.createElement('div');
        modal.className = 'cw-upd-back';
        modal.innerHTML =
            '<div class="cw-upd" role="dialog" aria-modal="true">' +
            '<div class="cw-upd-head"><span class="cw-upd-ic">!</span><b class="cw-upd-title">' + esc(title) + '</b></div>' +
            '<div class="cw-upd-body">' + esc(body) + '</div>' +
            '<div class="cw-upd-links">' + links + '</div>' +
            '<div class="cw-upd-foot"><button type="button" class="cw-upd-close">' + esc(backLabel || 'Back') + '</button></div>' +
            '</div>';

        host.appendChild(modal);

        var linkNodes = modal.querySelectorAll('.cw-upd-link');
        for (var i = 0; i < linkNodes.length; i++) {
            (function (node) {
                node.addEventListener('click', function () {
                    var url = urls[parseInt(node.getAttribute('data-url'), 10)];
                    if (!url) return;
                    if (dotnetRef && dotnetRef.invokeMethodAsync) {
                        dotnetRef.invokeMethodAsync('OpenUrl', url);
                    } else {
                        window.open(url, '_blank');
                    }
                });
            })(linkNodes[i]);
        }

        var closeButton = modal.querySelector('.cw-upd-close');
        if (closeButton) closeButton.addEventListener('click', closeUpdate);
    }

    /* 按顺序加载外部脚本（幂等）：用于战役沙盘的本地 three.js 与场景脚本按需注入。
       参数逐个传入（避免数组跨 JSInterop 序列化差异）。 */
    function loadScripts() {
        var list = Array.prototype.slice.call(arguments).filter(function (s) { return !!s; });
        return list.reduce(function (pending, src) {
            return pending.then(function () {
                if (document.querySelector('script[data-cw-src="' + src + '"]')) return;
                return new Promise(function (resolve, reject) {
                    var el = document.createElement('script');
                    el.src = src;
                    el.async = false;
                    el.setAttribute('data-cw-src', src);
                    el.onload = function () { resolve(); };
                    el.onerror = function () { reject(new Error('script load failed: ' + src)); };
                    document.head.appendChild(el);
                });
            });
        }, Promise.resolve());
    }

    /* 首页纵深视差：把鼠标位置换算成 -1..1 的 CSS 变量写到 :root，
       由 plugin.css 的 .cw-mm-col / .stage::after 消费。
       只在主菜单（存在 .cw-menu）时更新，其它页面直接跳过；rAF 节流。 */
    function initDepthParallax() {
        var root = document.documentElement;
        if (window.matchMedia) {
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
        }

        var pending = false;
        var mx = 0;
        var my = 0;

        function apply() {
            pending = false;
            if (!document.querySelector('.cw-menu')) return;
            root.style.setProperty('--cw-px', mx.toFixed(3));
            root.style.setProperty('--cw-py', my.toFixed(3));
        }

        document.addEventListener('mousemove', function (e) {
            mx = (e.clientX / window.innerWidth) * 2 - 1;
            my = (e.clientY / window.innerHeight) * 2 - 1;
            if (!pending) {
                pending = true;
                window.requestAnimationFrame(apply);
            }
        }, { passive: true });

        document.addEventListener('mouseleave', function () {
            mx = 0;
            my = 0;
            apply();
        });
    }

    /* 背景浮尘：一层缓慢上浮的微粒，只在主菜单显示；
       canvas 固定铺满视口且不拦截鼠标，粒子数量固定、开销很小。 */
    function initDust() {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        var canvas = document.createElement('canvas');
        canvas.id = 'cw-dust';
        // 挂在 .stage 里（夹在全屏视频与菜单面板之间）；挂 body 会被宿主应用根节点的层叠上下文盖住
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;opacity:.6';

        var ctx = canvas.getContext('2d');
        var particles = [];
        var count = 46;

        function resize() {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
        }
        resize();
        window.addEventListener('resize', resize);

        for (var i = 0; i < count; i++) {
            particles.push({
                x: Math.random(),
                y: Math.random(),
                r: Math.random() * 1.4 + 0.4,
                v: Math.random() * 0.00012 + 0.00004,
                phase: Math.random() * Math.PI * 2,
                alpha: Math.random() * 0.45 + 0.15
            });
        }

        function frame() {
            var host = document.querySelector('.stage');
            if (!host || !document.querySelector('.cw-menu')) {
                if (canvas.parentElement) canvas.parentElement.removeChild(canvas);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                window.requestAnimationFrame(frame);
                return;
            }
            if (canvas.parentElement !== host) host.appendChild(canvas);

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (var i = 0; i < particles.length; i++) {
                var p = particles[i];
                p.y -= p.v;
                if (p.y < -0.02) {
                    p.y = 1.02;
                    p.x = Math.random();
                }
                var x = (p.x + Math.sin(p.phase + p.y * 6) * 0.012) * canvas.width;
                var y = p.y * canvas.height;
                ctx.fillStyle = 'rgba(190,228,250,' + p.alpha + ')';
                ctx.beginPath();
                ctx.arc(x, y, p.r, 0, Math.PI * 2);
                ctx.fill();
            }
            window.requestAnimationFrame(frame);
        }

        window.requestAnimationFrame(frame);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            initDepthParallax();
            initDust();
        });
    } else {
        initDepthParallax();
        initDust();
    }

    window.cwUi = {
        ping: function () { },
        showTips: showTips,
        hideTips: hideTips,
        showUpdate: showUpdate,
        closeUpdate: closeUpdate,
        loadScripts: loadScripts,
        lastError: function () { return window.__cwErr || ''; }
    };
})();

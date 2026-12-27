// ============================================================
// maimai ちほー距離計算器 (Chiho Distance Calculator)
// 使用方式：在 maimai DX NET 的 mapDetail 頁面
// 於瀏覽器的 Console 中貼上此腳本並執行
// 或製作成書籤列 (Bookmarklet)
// 支援: maimaidx-eng.com / maimaidx.jp
// ============================================================

(async function () {
  'use strict';

  // ── 0. 防止重複注入 ──
  if (document.getElementById('chiho-calc-panel')) {
    document.getElementById('chiho-calc-panel').remove();
  }
  document.querySelectorAll('.chiho-dist-lbl').forEach(el => el.remove());

  // ── 1. 偵測地圖名稱 ──
  let mapName = '';
  const nameEl = document.querySelector('.mapdetail_name_block_inner span');
  if (nameEl) {
    mapName = nameEl.textContent.trim();
  }
  if (!mapName) {
    const allText = document.body.innerText;
    const patterns = [
      /([^\n\r]{2,30}ちほー\d*)/,
      /([^\n\r]{2,30}エリア[^\n\r]{0,10})/,
      /(BLACK ROSE[^\n\r]{0,15})/,
      /(KALEIDXSCOPE[^\n\r]{0,20})/,
    ];
    for (const p of patterns) {
      const m = allText.match(p);
      if (m) { mapName = m[1].trim(); break; }
    }
  }

  // ── 2. 偵測已行走距離 ──
  let currentKm = 0;
  const totalEl = document.querySelector('.mapdetail_total');
  if (totalEl) {
    const m = totalEl.textContent.match(/(\d[\d,]*)/);
    if (m) currentKm = parseInt(m[1].replace(/,/g, ''), 10);
  }
  if (currentKm === 0) {
    const allText = document.body.innerText;
    const kmMatch = allText.match(/(\d[\d,]*)\s*Km/i);
    if (kmMatch) currentKm = parseInt(kmMatch[1].replace(/,/g, ''), 10);
  }

  // 剩餘距離提示
  let kmLeftText = '';
  const leftEl = document.querySelector('.see_through_block');
  if (leftEl) {
    const t = leftEl.textContent.trim();
    if (t.includes('left') || t.includes('km')) kmLeftText = t;
  }

  // ── 3. 偵測獎勵圖標完成狀態 ──
  const rewardBlocks = document.querySelectorAll('.see_through_area .basic_block');
  const completedIndices = new Set();
  const getIconIndices = new Set(); // 追蹤有 GET icon 的 block（用於 rem===0 嚴格判定）
  rewardBlocks.forEach((block, idx) => {
    const hasGetIcon = !!block.querySelector('img[src*="get"]');
    const hasGrayImg = !!block.querySelector('.gray_img');
    if (hasGetIcon) getIconIndices.add(idx);
    if (hasGetIcon || !hasGrayImg) {
      if (idx === 0 && currentKm === 0) return;
      completedIndices.add(idx);
    }
  });

  // ── 工具函數 ──

  const cleanStr = s => s ? s.toLowerCase()
    .replace(/[\s\u3000\-－~～_\.]/g, '')
    .replace(/[「」『』【】()（）[\]]/g, '')
    .replace(/\*+/g, '') : '';

  function isMatch(raw1, raw2) {
    const s1 = cleanStr(raw1);
    const s2 = cleanStr(raw2);
    if (!s1 || !s2) return false;
    if (s1 === s2) return true;
    const num1 = (s1.match(/\d+/g) || []).join('');
    const num2 = (s2.match(/\d+/g) || []).join('');
    if (num1 !== num2) return false;
    return s1.includes(s2) || s2.includes(s1);
  }

  /** 判斷是否為不在網頁上顯示圖標的純樂曲或譜面解禁 */
  function isMusicUnlock(type) {
    if (!type) return false;
    const t = type.toLowerCase();
    if (window.location.href.includes('eventMapLogDetail')) {
      return t.includes('楽曲') || t.includes('曲名') || t.includes('譜面') || t.includes('曲');
    }
    if (t.includes('課題') || t.includes('チャレンジ')) return false;
    return t.includes('楽曲') || t.includes('曲名') || t.includes('譜面') || t.includes('曲');
  }

  /** 判斷是否為課題曲（預設解禁，不會在網頁上顯示圖標） */
  /** 注意：パーフェクトチャレンジ有圖標，不在此過濾範圍 */
  function isTaskSong(type) {
    if (!type) return false;
    const t = type.toLowerCase();
    if (t.includes('パーフェクトチャレンジ')) return false;
    return t.includes('課題');
  }

  /** 判斷是否為歌曲類獎勵（楽曲、解禁楽曲、課題曲、パーフェクトチャレンジ楽曲、譜面等） */
  function isSongReward(type) {
    if (!type) return false;
    const t = type.toLowerCase();
    return t.includes('曲') || t.includes('譜面') || t.includes('課題') || t.includes('パーフェクトチャレンジ');
  }

  /** 產生 YouTube 搜尋連結（maimai <song>） */
  function getYoutubeSearchUrl(songName) {
    const cleanName = (songName || '').replace(/\s*[（(](?:DX|でらっくす|スタンダード|宴)?譜面[）)]\s*$/i, '').trim();
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(`maimai ${cleanName || songName}`)}`;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function pKm(s) { return s ? parseInt(s.replace(/,/g, '').replace(/\s/g, ''), 10) : NaN; }

  // ── 完成狀態判定 ──

  let activeMapData = null;

  function isRewardDone(i, cumulative, currentKm, mappedDomIdx) {
    const rem = cumulative - currentKm;
    if (rem < 0) return true;
    if (rem === 0) {
      if (mappedDomIdx !== undefined && mappedDomIdx !== -1) {
        // rem === 0 時，要求有 GET icon 才算完成
        // 避免課題曲到達距離但尚未解鎖時被誤判為已達成
        if (getIconIndices.has(mappedDomIdx)) return true;
      } else {
        if (completedIndices.has(i)) return true;
      }
      if (rewardBlocks.length > 0 && completedIndices.has(rewardBlocks.length - 1)) {
        const maxCumulative = activeMapData && activeMapData.rewards.length > 0
          ? activeMapData.rewards[activeMapData.rewards.length - 1].cumulative
          : 0;
        if (cumulative >= maxCumulative) return true;
      }
    }
    return false;
  }

  // ── DOM 對齊：將 Wiki 獎勵列表與網頁獎勵圖標對齊 ──

  function alignRewardsToBlocks(processedRewards, blocks) {
    if (processedRewards.length === blocks.length) {
      return processedRewards.map((_, idx) => idx);
    }

    // 策略一：先扣除課題曲，檢查與圖標數量是否相符
    const nonTaskIndices = [];
    processedRewards.forEach((r, idx) => {
      if (!isTaskSong(r.type)) {
        nonTaskIndices.push(idx);
      }
    });

    if (nonTaskIndices.length === blocks.length) {
      console.log('[Chiho] 策略一命中：扣除課題曲後數量相符，使用課題曲過濾對齊');
      const wikiToDomMap = new Array(processedRewards.length).fill(-1);
      nonTaskIndices.forEach((wikiIdx, domIdx) => {
        wikiToDomMap[wikiIdx] = domIdx;
      });
      return wikiToDomMap;
    }

    // 策略二：扣除所有樂曲相關獎勵（含課題曲），檢查與圖標數量是否相符
    const nonMusicIndices = [];
    processedRewards.forEach((r, idx) => {
      if (!isMusicUnlock(r.type) && !isTaskSong(r.type)) {
        nonMusicIndices.push(idx);
      }
    });

    if (nonMusicIndices.length === blocks.length) {
      console.log('[Chiho] 策略二命中：扣除所有樂曲相關獎勵後數量相符，使用樂曲過濾對齊');
      const wikiToDomMap = new Array(processedRewards.length).fill(-1);
      nonMusicIndices.forEach((wikiIdx, domIdx) => {
        wikiToDomMap[wikiIdx] = domIdx;
      });
      return wikiToDomMap;
    }

    // 策略三：智慧對齊（按任務/獎勵分類）
    const domTaskBlocks = [];
    const domRewardBlocks = [];
    blocks.forEach((block, idx) => {
      const isTask = !!block.querySelector('.mapdetail_taskmusic_icon, .mapdetail_perfectchallenge_icon');
      if (isTask) {
        domTaskBlocks.push({ block, originalIdx: idx });
      } else {
        domRewardBlocks.push({ block, originalIdx: idx });
      }
    });

    const wikiTaskRewards = [];
    const wikiRewardRewards = [];
    processedRewards.forEach((r, idx) => {
      const isTask = r.type && (r.type.includes('パーフェクトチャレンジ') || r.type.includes('課題'));
      if (isTask) {
        wikiTaskRewards.push({ r, originalIdx: idx });
      } else {
        wikiRewardRewards.push({ r, originalIdx: idx });
      }
    });

    const wikiToDomMap = new Array(processedRewards.length).fill(-1);

    const rewardCount = Math.min(domRewardBlocks.length, wikiRewardRewards.length);
    for (let i = 0; i < rewardCount; i++) {
      wikiToDomMap[wikiRewardRewards[i].originalIdx] = domRewardBlocks[i].originalIdx;
    }

    const taskCount = Math.min(domTaskBlocks.length, wikiTaskRewards.length);
    for (let i = 0; i < taskCount; i++) {
      wikiToDomMap[wikiTaskRewards[i].originalIdx] = domTaskBlocks[i].originalIdx;
    }

    const unmappedCount = wikiToDomMap.filter(x => x === -1).length;
    if (unmappedCount > 0 && processedRewards.length <= blocks.length) {
      const mappedCount = processedRewards.length - unmappedCount;
      if (unmappedCount >= Math.ceil(mappedCount * 0.25)) {
        console.warn('[Chiho] 智慧對齊有過多未映射項目，回退為順序對齊');
        return processedRewards.map((_, idx) => idx < blocks.length ? idx : -1);
      }
    }

    return wikiToDomMap;
  }

  // ── 4. 面板 UI ──

  const panel = document.createElement('div');
  panel.id = 'chiho-calc-panel';
  panel.style.cssText = `
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0,0,0,0.78); z-index: 99999;
    display: flex; align-items: center; justify-content: center;
    font-family: 'Segoe UI', 'Noto Sans JP', 'Microsoft JhengHei', sans-serif;
  `;

  const detectedInfo = mapName
    ? `<span style="color:#818cf8; font-weight:600;">${mapName}</span>`
    : '<span style="color:#f87171;">未偵測到（請手動輸入）</span>';

  panel.innerHTML = `
    <div id="chiho-calc-content" style="
      background: #0f172a;
      border-radius: 20px; padding: 24px 28px; max-width: 680px; width: 92%;
      max-height: 88vh; overflow-y: auto; color: #e2e8f0;
      box-shadow: 0 25px 60px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.05);
      border: 1px solid rgba(99, 102, 241, 0.25);
      scrollbar-width: thin; scrollbar-color: rgba(99,102,241,0.3) transparent;
    ">
      <!-- Header -->
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:18px;">
        <div style="display:flex; align-items:center; gap:10px;">
          <span style="font-size:26px; filter:drop-shadow(0 0 8px rgba(99,102,241,0.5));">🗺️</span>
          <div>
            <h2 style="margin:0; font-size:17px; font-weight:700; color:#818cf8;">
              ちほー距離計算器
            </h2>
            <div style="font-size:10px; color:#475569; margin-top:1px;">Chiho Distance Calculator</div>
          </div>
        </div>
        <button id="chiho-close-btn" style="
          background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.25);
          color:#f87171; border-radius:8px; padding:5px 12px; cursor:pointer; font-size:13px;
        ">✕</button>
      </div>

      <!-- 偵測資訊 -->
      <div style="
        background:rgba(99,102,241,0.08); border:1px solid rgba(99,102,241,0.18);
        border-radius:12px; padding:12px 14px; margin-bottom:14px;
      ">
        <div style="display:flex; gap:16px; flex-wrap:wrap;">
          <div style="flex:1; min-width:160px;">
            <div style="font-size:10px; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:3px;">📍 偵測到的地圖</div>
            <div style="font-size:15px;">${detectedInfo}</div>
          </div>
          <div>
            <div style="font-size:10px; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:3px;">🏃 已行走距離</div>
            <div style="font-size:15px; color:#34d399; font-weight:600;">${currentKm.toLocaleString()} Km</div>
          </div>
          ${rewardBlocks.length ? `<div>
            <div style="font-size:10px; color:#64748b; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:3px;">🎁 獎勵數量</div>
            <div style="font-size:15px; color:#fbbf24; font-weight:600;">${rewardBlocks.length} 個</div>
          </div>` : ''}
        </div>
        ${kmLeftText ? `<div style="margin-top:10px; font-size:12px; color:#94a3b8; background:rgba(15,23,42,0.5); padding:6px 10px; border-radius:6px;">💬 ${kmLeftText}</div>` : ''}
      </div>

      <!-- 輸入區 -->
      <div style="margin-bottom:14px;">
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <input id="chiho-map-input" type="text" placeholder="輸入地圖名稱（日文原名）" value="${mapName}" style="
            flex:1; padding:9px 12px; border-radius:10px; border:1px solid rgba(99,102,241,0.25);
            background:rgba(15,23,42,0.9); color:#e2e8f0; font-size:13px; outline:none;
          ">
          <input id="chiho-km-input" type="number" placeholder="Km" value="${currentKm}" style="
            width:80px; padding:9px 12px; border-radius:10px; border:1px solid rgba(99,102,241,0.25);
            background:rgba(15,23,42,0.9); color:#e2e8f0; font-size:13px; outline:none; text-align:center;
          ">
        </div>
        <button id="chiho-search-btn" style="
          width:100%; padding:10px; border-radius:10px; border:none;
          background:#6366f1;
          color:white; font-size:14px; font-weight:600; cursor:pointer;
          box-shadow:0 4px 18px rgba(99,102,241,0.35);
        ">🔍 從 Wiki 查詢獎勵距離資訊</button>
      </div>

      <!-- 結果區 -->
      <div id="chiho-result">
        <div style="text-align:center; color:#475569; padding:16px; font-size:13px;">
          點擊上方按鈕開始查詢
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(panel);

  // 關閉
  document.getElementById('chiho-close-btn').onclick = () => panel.remove();
  panel.onclick = (e) => { if (e.target === panel) panel.remove(); };

  // 行走距離連動
  document.getElementById('chiho-km-input').oninput = () => {
    if (activeMapData) refreshUI();
  };

  // ── 5. 查詢按鈕 ──
  document.getElementById('chiho-search-btn').onclick = async () => {
    const searchName = document.getElementById('chiho-map-input').value.trim();
    const resultDiv = document.getElementById('chiho-result');

    if (!searchName) {
      resultDiv.innerHTML = '<div style="color:#f87171; text-align:center; padding:14px;">⚠️ 請輸入地圖名稱！</div>';
      return;
    }

    resultDiv.innerHTML = `
      <div style="text-align:center; padding:20px;">
        <div style="display:inline-block; width:24px; height:24px; border:3px solid rgba(99,102,241,0.2);
          border-top-color:#818cf8; border-radius:50%; animation:chihoSpin 0.7s linear infinite;"></div>
        <div style="color:#64748b; margin-top:8px; font-size:12px;">正在從 Gamerch Wiki 抓取「${searchName}」的資料...</div>
      </div>
      <style>@keyframes chihoSpin { to { transform:rotate(360deg); } }</style>
    `;

    try {
      const data = await fetchMapData(searchName);
      if (data && data.rewards.length > 0) {
        activeMapData = data;
        refreshUI();
      } else {
        resultDiv.innerHTML = `
          <div style="text-align:center; padding:18px;">
            <div style="font-size:28px; margin-bottom:8px;">😢</div>
            <div style="color:#f87171; font-weight:600; font-size:14px; margin-bottom:6px;">找不到「${searchName}」</div>
            <div style="font-size:11px; color:#64748b; line-height:1.7;">
              無法在 Gamerch Wiki 找到地圖或表格資料。<br>請確認地圖名稱是否正確（日文原名）。
            </div>
          </div>
        `;
      }
    } catch (err) {
      resultDiv.innerHTML = `<div style="color:#f87171; text-align:center; padding:14px;">❌ ${err.message}</div>`;
      console.error('[Chiho]', err);
    }
  };

  // ── 6. 資料來源 ──

  const G_CHIHO_MAP = {
    "#コンパスちほー": "https://gamerch.com/maimai/533869#outline__%23%E3%82%B3%E3%83%B3%E3%83%91%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC",
    "10周年記念ちほー": "https://gamerch.com/maimai/534688#10th_Anniversary",
    "10周年記念ちほー2": "https://gamerch.com/maimai/797298#10th_Anniversary2",
    "7sRefちほー": "https://gamerch.com/maimai/534019#outline__7sRef%E3%81%A1%E3%81%BB%E3%83%BC",
    "7sRefちほー2": "https://gamerch.com/maimai/534019#outline__7sRef%E3%81%A1%E3%81%BB%E3%83%BC2",
    "7sRefちほー3": "https://gamerch.com/maimai/534019#outline__7sRef%E3%81%A1%E3%81%BB%E3%83%BC3",
    "7sRefちほー4": "https://gamerch.com/maimai/534019#outline__7sRef%E3%81%A1%E3%81%BB%E3%83%BC4",
    "Arcaeaちほー": "https://gamerch.com/maimai/533913#outline__Arcaeaちほー",
    "Arcaeaちほー2": "https://gamerch.com/maimai/714449#Arcaea2",
    "Arcaeaちほー3": "https://gamerch.com/maimai/910515#Arcaea3",
    "BLACK ROSEちほー": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC",
    "BLACK ROSEちほー10": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC10",
    "BLACK ROSEちほー11": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC11",
    "BLACK ROSEちほー2 二つの仮面篇": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC2%20%E4%BA%8C%E3%81%A4%E3%81%AE%E4%BB%AE%E9%9D%A2%E7%AF%87",
    "BLACK ROSEちほー2 黒薔薇病篇": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC2%20%E9%BB%92%E8%96%94%E8%96%87%E7%97%85%E7%AF%87",
    "BLACK ROSEちほー3": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC3",
    "BLACK ROSEちほー4": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC4",
    "BLACK ROSEちほー5": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC5",
    "BLACK ROSEちほー6": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC6",
    "BLACK ROSEちほー7": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC7",
    "BLACK ROSEちほー8": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC8",
    "BLACK ROSEちほー9": "https://gamerch.com/maimai/534027#outline__BLACK%20ROSE%E3%81%A1%E3%81%BB%E3%83%BC9",
    "CHUNITHMちほー": "https://gamerch.com/maimai/534688#CHUNITHM",
    "CHUNITHMちほー2": "https://gamerch.com/maimai/714449#Chunithm2",
    "CHUNITHMちほー3": "https://gamerch.com/maimai/839192#Chunithm3",
    "CHUNITHMちほー4": "https://gamerch.com/maimai/941805#CHUNITHM4",
    "CHUNITHMちほー5": "https://gamerch.com/maimai/533627#outline__CHUNITHM%E3%81%A1%E3%81%BB%E3%83%BC5",
    "D4DJ Groovy Mixちほー": "https://gamerch.com/maimai/534688#D4DJ",
    "DECO*27ちほー": "https://gamerch.com/maimai/714449#DECO27",
    "DECO*27ちほー2": "https://gamerch.com/maimai/941805#DECO27_2",
    "DEEMOちほー": "https://gamerch.com/maimai/1014763#outline__DEEMO%E3%81%A1%E3%81%BB%E3%83%BC",
    "Diverse Systemちほー": "https://gamerch.com/maimai/534688#Diverse_System",
    "FEAT CONTESTちほー": "https://gamerch.com/maimai/973984#FEAT_CONTEST",
    "FEAT CONTESTちほー2": "https://gamerch.com/maimai/533627#outline__FEAT%20CONTEST%E3%81%A1%E3%81%BB%E3%83%BC2",
    "GYARIちほー": "https://gamerch.com/maimai/533828#outline__GYARIちほー",
    "GYARIちほー2": "https://gamerch.com/maimai/533913#outline__GYARIちほー2",
    "HARDCORE TANO*Cちほー": "https://gamerch.com/maimai/533946#outline__HARDCORE TANO*Cちほー",
    "HARDCORE TANO*Cちほー2": "https://gamerch.com/maimai/871568#HARDCORE_TANOC2",
    "HaNaMiNaちほー": "https://gamerch.com/maimai/533946#outline__HaNaMiNaちほー",
    "IOSYSちほー": "https://gamerch.com/maimai/973984#IOSYS",
    "MEGAREXちほー": "https://gamerch.com/maimai/797298#MEGAREX",
    "MonsterZ MATEちほー": "https://gamerch.com/maimai/910515#MonsterZ_MATE",
    "Muse Dashちほー": "https://gamerch.com/maimai/797298#MuseDash",
    "NEEDY GIRL OVERDOSEちほー": "https://gamerch.com/maimai/871568#NEEDY_GIRL_OVERDOSE",
    "NEEDY GIRL OVERDOSEちほー2": "https://gamerch.com/maimai/941805#NEEDY_GIRL_OVERDOSE2",
    "Paradigm: Rebootちほー": "https://gamerch.com/maimai/973984#outline__Paradigm%3A%20Reboot%E3%81%A1%E3%81%BB%E3%83%BC",
    "Phigrosちほー": "https://gamerch.com/maimai/941805#Phigros",
    "Project DIVAちほー": "https://gamerch.com/maimai/533828#outline__Project DIVAちほー",
    "Project DIVAちほー2": "https://gamerch.com/maimai/533869#outline__Project DIVAちほー2",
    "Project DIVAちほー3": "https://gamerch.com/maimai/534104#DIVA3",
    "Project ONSOKUちほー": "https://gamerch.com/maimai/973984#Project_ONSOKU",
    "Rain Dropsちほー": "https://gamerch.com/maimai/534104#Rain_Drops",
    "Rain Dropsちほー2": "https://gamerch.com/maimai/534688#Rain_Drops2",
    "SSSS.GRIDMANちほー": "https://gamerch.com/maimai/533828#outline__SSSS.GRIDMANちほー",
    "TJ.hangneilちほー": "https://gamerch.com/maimai/839192#TJhangneil",
    "WACCAちほー": "https://gamerch.com/maimai/839192#WACCA",
    "ZONeちほー": "https://gamerch.com/maimai/714449#ZONe",
    "cosMo@暴走Pちほー": "https://gamerch.com/maimai/534104#cosMo",
    "cosMo@暴走Pちほー2": "https://gamerch.com/maimai/973984#cosMo2",
    "kawaiiちほー": "https://gamerch.com/maimai/534050#outline__kawaii%E3%81%A1%E3%81%BB%E3%83%BC",
    "kawaiiちほー2": "https://gamerch.com/maimai/534050#outline__kawaii%E3%81%A1%E3%81%BB%E3%83%BC2",
    "sasakure.UKちほー": "https://gamerch.com/maimai/839192#sasakureUK",
    "syudouちほー": "https://gamerch.com/maimai/714449#syudou",
    "いよわちほー": "https://gamerch.com/maimai/839192#iyowa",
    "いらすとやちほー": "https://gamerch.com/maimai/533913#outline__いらすとやちほー",
    "うちの娘の為ならば、俺はもしかしたら魔王も倒せるかもしれない。ちほー": "https://gamerch.com/maimai/533869#outline__うちの娘の為ならば、俺はもしかしたら魔王も倒せるかもしれない。ちほー",
    "おめがシスターズちほー": "https://gamerch.com/maimai/910515#omega_sisters",
    "かいりきベアちほー": "https://gamerch.com/maimai/533913#outline__かいりきベアちほー",
    "かいりきベアちほー2": "https://gamerch.com/maimai/910515#kairikibear2",
    "かぐや様は告らせたい～天才たちの恋愛頭脳戦～ちほー": "https://gamerch.com/maimai/533869#outline__かぐや様は告らせたい～天才たちの恋愛頭脳戦～ちほー",
    "からめるちほー": "https://gamerch.com/maimai/533828#outline__からめるちほー",
    "からめるちほー2": "https://gamerch.com/maimai/797298#karameru2",
    "けものフレンズ2ちほー": "https://gamerch.com/maimai/533828#outline__%E3%81%91%E3%82%82%E3%81%AE%E3%83%95%E3%83%AC%E3%83%B3%E3%82%BA2%E3%81%A1%E3%81%BB%E3%83%BC",
    "こっちのけんとちほー": "https://gamerch.com/maimai/973984#kocch_no_kento",
    "ご注文はうさぎですか？？ちほー": "https://gamerch.com/maimai/533913#outline__ご注文はうさぎですか？？ちほー",
    "さなちゃんねるちほー": "https://gamerch.com/maimai/714449#Sana_channel",
    "しぐれういちほー": "https://gamerch.com/maimai/973984#ui_shig",
    "しゅわしゅわちほー": "https://gamerch.com/maimai/533997#outline__%E3%81%97%E3%82%85%E3%82%8F%E3%81%97%E3%82%85%E3%82%8F%E3%81%A1%E3%81%BB%E3%83%BC",
    "しゅわしゅわちほー2": "https://gamerch.com/maimai/533997#outline__%E3%81%97%E3%82%85%E3%82%8F%E3%81%97%E3%82%85%E3%82%8F%E3%81%A1%E3%81%BB%E3%83%BC2",
    "しゅわーランドちほー": "https://gamerch.com/maimai/533908#outline__%E3%81%97%E3%82%85%E3%82%8F%E3%83%BC%E3%83%A9%E3%83%B3%E3%83%89%E3%81%A1%E3%81%BB%E3%83%BC",
    "しゅわーランドちほー2": "https://gamerch.com/maimai/533908#outline__%E3%81%97%E3%82%85%E3%82%8F%E3%83%BC%E3%83%A9%E3%83%B3%E3%83%89%E3%81%A1%E3%81%BB%E3%83%BC2",
    "すみっコぐらしちほー": "https://gamerch.com/maimai/533946#outline__すみっコぐらしちほー",
    "すりぃちほー": "https://gamerch.com/maimai/534688#three",
    "そらみこちほー": "https://gamerch.com/maimai/533913#outline__そらみこちほー",
    "でらっくすちほー": "https://gamerch.com/maimai/533908#outline__%E3%81%A7%E3%82%89%E3%81%A3%E3%81%8F%E3%81%99%E3%81%A1%E3%81%BB%E3%83%BC",
    "でらっくすちほー2": "https://gamerch.com/maimai/533908#outline__%E3%81%A7%E3%82%89%E3%81%A3%E3%81%8F%E3%81%99%E3%81%A1%E3%81%BB%E3%83%BC2",
    "なないろちほー": "https://gamerch.com/maimai/533997#outline__%E3%81%AA%E3%81%AA%E3%81%84%E3%82%8D%E3%81%A1%E3%81%BB%E3%83%BC",
    "ななひらちほー": "https://gamerch.com/maimai/910515#Nanahira",
    "にじさんじちほー": "https://gamerch.com/maimai/533913#outline__にじさんじちほー",
    "にじさんじのB級バラエティ（仮）ちほー": "https://gamerch.com/maimai/871568#nijibara",
    "はじまりのちほー": "https://gamerch.com/maimai/533997#outline__%E3%81%AF%E3%81%98%E3%81%BE%E3%82%8A%E3%81%AE%E3%81%A1%E3%81%BB%E3%83%BC",
    "はじまりのちほー2": "https://gamerch.com/maimai/533997#outline__%E3%81%AF%E3%81%98%E3%81%BE%E3%82%8A%E3%81%AE%E3%81%A1%E3%81%BB%E3%83%BC2",
    "はるまきごはんちほー": "https://gamerch.com/maimai/533946#outline__はるまきごはんちほー",
    "ぼくわたチャンネルちほー": "https://gamerch.com/maimai/1014763#outline__%E3%81%BC%E3%81%8F%E3%82%8F%E3%81%9F%E3%83%81%E3%83%A3%E3%83%B3%E3%83%8D%E3%83%AB%E3%81%A1%E3%81%BB%E3%83%BC",
    "まいまいまいごえんちほー": "https://gamerch.com/maimai/871568#maimaimaigoen",
    "まじかるちほー": "https://gamerch.com/maimai/533908#outline__%E3%81%BE%E3%81%98%E3%81%8B%E3%82%8B%E3%81%A1%E3%81%BB%E3%83%BC",
    "まちカドまぞくちほー": "https://gamerch.com/maimai/533913#outline__まちカドまぞくちほー",
    "みかんヶ岡ちほー 月夜通り": "https://gamerch.com/maimai/534028#outline__%E3%81%BF%E3%81%8B%E3%82%93%E3%83%B6%E5%B2%A1%E3%81%A1%E3%81%BB%E3%83%BC%20%E6%9C%88%E5%A4%9C%E9%80%9A%E3%82%8A",
    "みかんヶ岡ちほー 朝焼け通り": "https://gamerch.com/maimai/534028#outline__%E3%81%BF%E3%81%8B%E3%82%93%E3%83%B6%E5%B2%A1%E3%81%A1%E3%81%BB%E3%83%BC%20%E6%9C%9D%E7%84%BC%E3%81%91%E9%80%9A%E3%82%8A",
    "ゆこぴちほー": "https://gamerch.com/maimai/871568#Yukopi",
    "ゆるキャン△ SEASON2ちほー": "https://gamerch.com/maimai/534104#yurucamp",
    "アイドルマスター SideMちほー": "https://gamerch.com/maimai/534104#idolmaster_SideM",
    "アイドルマスター ミリオンライブ！ちほー": "https://gamerch.com/maimai/534104#idolmaster_millionlive",
    "イロドリミドリちほー": "https://gamerch.com/maimai/533828#outline__イロドリミドリちほー",
    "イロドリミドリちほー2": "https://gamerch.com/maimai/1014763#outline__%E3%82%A4%E3%83%AD%E3%83%89%E3%83%AA%E3%83%9F%E3%83%89%E3%83%AA%E3%81%A1%E3%81%BB%E3%83%BC2",
    "オンゲキちほー": "https://gamerch.com/maimai/533910#ongeki",
    "オンゲキちほー2": "https://gamerch.com/maimai/533910#ongeki2",
    "オンゲキちほー3": "https://gamerch.com/maimai/533910#ongeki3",
    "オンゲキちほー4": "https://gamerch.com/maimai/533910#ongeki4",
    "オンゲキちほー5": "https://gamerch.com/maimai/533910#ongeki5",
    "オンゲキちほー6": "https://gamerch.com/maimai/533910#ongeki6",
    "オンゲキちほー7": "https://gamerch.com/maimai/533910#ongeki7",
    "オンゲキちほー8": "https://gamerch.com/maimai/533910#ongeki8",
    "オンゲキちほー9": "https://gamerch.com/maimai/533910#ongeki9",
    "オーイシ×加藤のピザラジオちほー": "https://gamerch.com/maimai/534104#okpizzaradio",
    "キノシタちほー": "https://gamerch.com/maimai/534104#kinoshita",
    "グルーヴコースターちほー": "https://gamerch.com/maimai/839192#groove",
    "グルーヴコースターちほー2": "https://gamerch.com/maimai/871568#GrooveCoaster2",
    "ゲームセンターCXちほー": "https://gamerch.com/maimai/534688#gamecenterCX",
    "サークルちほー": "https://gamerch.com/maimai/533908#outline__%E3%82%B5%E3%83%BC%E3%82%AF%E3%83%AB%E3%81%A1%E3%81%BB%E3%83%BC",
    "サークルちほー2": "https://gamerch.com/maimai/533908#outline__%E3%82%B5%E3%83%BC%E3%82%AF%E3%83%AB%E3%81%A1%E3%81%BB%E3%83%BC2",
    "スカイストリートちほー": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC",
    "スカイストリートちほー2": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC2",
    "スカイストリートちほー3": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC3",
    "スカイストリートちほー4": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC4",
    "スカイストリートちほー5": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC5",
    "スカイストリートちほー6": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC6",
    "スカイストリートちほー7": "https://gamerch.com/maimai/534028#outline__%E3%82%B9%E3%82%AB%E3%82%A4%E3%82%B9%E3%83%88%E3%83%AA%E3%83%BC%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC7",
    "ゾンビランドサガちほー": "https://gamerch.com/maimai/533828#outline__ゾンビランドサガちほー",
    "ツユちほー": "https://gamerch.com/maimai/534688#tuyu",
    "デコミクちほー": "https://gamerch.com/maimai/533627#outline__%E3%83%87%E3%82%B3%E3%83%9F%E3%82%AF%E3%81%A1%E3%81%BB%E3%83%BC",
    "トリコロちほー": "https://gamerch.com/maimai/533997#outline__%E3%83%88%E3%83%AA%E3%82%B3%E3%83%AD%E3%81%A1%E3%81%BB%E3%83%BC",
    "トリコロちほー2": "https://gamerch.com/maimai/533997#outline__%E3%83%88%E3%83%AA%E3%82%B3%E3%83%AD%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ドラゴンちほー": "https://gamerch.com/maimai/534020#outline__%E3%83%89%E3%83%A9%E3%82%B4%E3%83%B3%E3%81%A1%E3%81%BB%E3%83%BC",
    "ドラゴンちほー2": "https://gamerch.com/maimai/534020#outline__%E3%83%89%E3%83%A9%E3%82%B4%E3%83%B3%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ドラゴンちほー3": "https://gamerch.com/maimai/534020#outline__%E3%83%89%E3%83%A9%E3%82%B4%E3%83%B3%E3%81%A1%E3%81%BB%E3%83%BC3",
    "ドラゴンちほー4": "https://gamerch.com/maimai/534020#outline__%E3%83%89%E3%83%A9%E3%82%B4%E3%83%B3%E3%81%A1%E3%81%BB%E3%83%BC4",
    "ナユタン星人ちほー": "https://gamerch.com/maimai/533913#outline__ナユタン星人ちほー",
    "ハピフェスちほー": "https://gamerch.com/maimai/533997#outline__%E3%83%8F%E3%83%94%E3%83%95%E3%82%A7%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC",
    "ハピフェスちほー2": "https://gamerch.com/maimai/533997#outline__%E3%83%8F%E3%83%94%E3%83%95%E3%82%A7%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC2",
    "バディーズちほー": "https://gamerch.com/maimai/533908#outline__%E3%83%90%E3%83%87%E3%82%A3%E3%83%BC%E3%82%BA%E3%81%A1%E3%81%BB%E3%83%BC",
    "バディーズちほー2": "https://gamerch.com/maimai/533908#outline__%E3%83%90%E3%83%87%E3%82%A3%E3%83%BC%E3%82%BA%E3%81%A1%E3%81%BB%E3%83%BC2",
    "パーリィちほー": "https://gamerch.com/maimai/533997#outline__%E3%83%91%E3%83%BC%E3%83%AA%E3%82%A3%E3%81%A1%E3%81%BB%E3%83%BC",
    "パーリィちほー2": "https://gamerch.com/maimai/533997#outline__%E3%83%91%E3%83%BC%E3%83%AA%E3%82%A3%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ヒメヒナちほー": "https://gamerch.com/maimai/797298#HIMEHINA",
    "ヒメヒナちほー2": "https://gamerch.com/maimai/1014763#outline__%E3%83%92%E3%83%A1%E3%83%92%E3%83%8A%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ビックカメラちほー": "https://gamerch.com/maimai/533946#outline__ビックカメラちほー",
    "ビートまりおちほー": "https://gamerch.com/maimai/941805#beatmario",
    "ピノキオピーちほー": "https://gamerch.com/maimai/797298#pinocchiop",
    "フェスティバルちほー": "https://gamerch.com/maimai/533908#outline__%E3%83%95%E3%82%A7%E3%82%B9%E3%83%86%E3%82%A3%E3%83%90%E3%83%AB%E3%81%A1%E3%81%BB%E3%83%BC",
    "フェスティバルちほー2": "https://gamerch.com/maimai/533908#outline__%E3%83%95%E3%82%A7%E3%82%B9%E3%83%86%E3%82%A3%E3%83%90%E3%83%AB%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ブルーアーカイブちほー": "https://gamerch.com/maimai/973984#bluearchive",
    "ブルーアーカイブちほー2": "https://gamerch.com/maimai/1014763#outline__%E3%83%96%E3%83%AB%E3%83%BC%E3%82%A2%E3%83%BC%E3%82%AB%E3%82%A4%E3%83%96%E3%81%A1%E3%81%BB%E3%83%BC2",
    "プリズムちほー": "https://gamerch.com/maimai/533908#outline__%E3%83%97%E3%83%AA%E3%82%BA%E3%83%A0%E3%81%A1%E3%81%BB%E3%83%BC",
    "プリズムちほー２": "https://gamerch.com/maimai/533908#outline__%E3%83%97%E3%83%AA%E3%82%BA%E3%83%A0%E3%81%A1%E3%81%BB%E3%83%BC%EF%BC%92",
    "プロジェクトセカイちほー": "https://gamerch.com/maimai/533913#outline__プロジェクトセカイちほー",
    "プロジェクトセカイちほー2": "https://gamerch.com/maimai/534104#Project_SEKAI2",
    "プロジェクトセカイちほー3": "https://gamerch.com/maimai/714449#Project_SEKAI3",
    "プロジェクトセカイちほー4": "https://gamerch.com/maimai/839192#Project_SEKAI4",
    "ヘブンバーンズレッドちほー": "https://gamerch.com/maimai/839192#heavenburnsred",
    "ポプテピピックちほー": "https://gamerch.com/maimai/533828#outline__ポプテピピックちほー",
    "ポンコツクエストちほー": "https://gamerch.com/maimai/533869#outline__ポンコツクエストちほー",
    "メダリストちほー": "https://gamerch.com/maimai/1014763#outline__%E3%83%A1%E3%83%80%E3%83%AA%E3%82%B9%E3%83%88%E3%81%A1%E3%81%BB%E3%83%BC",
    "メトロポリスちほー": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC",
    "メトロポリスちほー10": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC10",
    "メトロポリスちほー11": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC11",
    "メトロポリスちほー2 イーシュ襲来": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC2%20%E3%82%A4%E3%83%BC%E3%82%B7%E3%83%A5%E8%A5%B2%E6%9D%A5",
    "メトロポリスちほー2 黒姫の逆襲": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC2%20%E9%BB%92%E5%A7%AB%E3%81%AE%E9%80%86%E8%A5%B2",
    "メトロポリスちほー3": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC3",
    "メトロポリスちほー4": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC4",
    "メトロポリスちほー5": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC5",
    "メトロポリスちほー6": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC6",
    "メトロポリスちほー7": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC7",
    "メトロポリスちほー8": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC8",
    "メトロポリスちほー9": "https://gamerch.com/maimai/534050#outline__%E3%83%A1%E3%83%88%E3%83%AD%E3%83%9D%E3%83%AA%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC9",
    "ユニバースちほー": "https://gamerch.com/maimai/533908#outline__%E3%83%A6%E3%83%8B%E3%83%90%E3%83%BC%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC",
    "ユニバースちほー2": "https://gamerch.com/maimai/533908#outline__%E3%83%A6%E3%83%8B%E3%83%90%E3%83%BC%E3%82%B9%E3%81%A1%E3%81%BB%E3%83%BC2",
    "ワールドダイスター 夢のステラリウムちほー": "https://gamerch.com/maimai/910515#worlddaistar",
    "三枝明那ちほー": "https://gamerch.com/maimai/941805#akina",
    "乙女ゲームの破滅フラグしかない悪役令嬢に転生してしまった…ちほー": "https://gamerch.com/maimai/533946#outline__乙女ゲームの破滅フラグしかない悪役令嬢に転生してしまった…ちほー",
    "五等分の花嫁∽ちほー": "https://gamerch.com/maimai/973984#5hanayome",
    "先輩がうざい後輩の話ちほー": "https://gamerch.com/maimai/714449#Senpaiga-uzai",
    "劇場版プロジェクトセカイ　壊れたセカイと歌えないミクちほー": "https://gamerch.com/maimai/973984#pjsekai_movie",
    "周防パトラちほー": "https://gamerch.com/maimai/871568#patra",
    "夢限大みゅーたいぷちほー": "https://gamerch.com/maimai/910515#yumemita",
    "天界ちほー": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC",
    "天界ちほー2": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC2",
    "天界ちほー3": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC3",
    "天界ちほー4": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC4",
    "天界ちほー5": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC5",
    "天界ちほー6": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC6",
    "天界ちほー7": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC7",
    "天界ちほー8": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC8",
    "天界ちほー9": "https://gamerch.com/maimai/533907#outline__%E5%A4%A9%E7%95%8C%E3%81%A1%E3%81%BB%E3%83%BC9",
    "宇宙すてーしょんちほー": "https://gamerch.com/maimai/533997#outline__%E5%AE%87%E5%AE%99%E3%81%99%E3%81%A6%E3%83%BC%E3%81%97%E3%82%87%E3%82%93%E3%81%A1%E3%81%BB%E3%83%BC",
    "宇宙すてーしょんちほー2": "https://gamerch.com/maimai/533997#outline__%E5%AE%87%E5%AE%99%E3%81%99%E3%81%A6%E3%83%BC%E3%81%97%E3%82%87%E3%82%93%E3%81%A1%E3%81%BB%E3%83%BC2",
    "宇崎ちゃんは遊びたい！ちほー": "https://gamerch.com/maimai/534104#uzakichan",
    "小春六花・夏色花梨・花隈千冬ちほー": "https://gamerch.com/maimai/941805#rikka_karin_chifuyu",
    "小林さんちのメイドラゴンSちほー": "https://gamerch.com/maimai/534688#maidragonS",
    "怪獣娘ちほー": "https://gamerch.com/maimai/533828#outline__怪獣娘ちほー",
    "裏 月面ちほー": "https://gamerch.com/maimai/813771#outline__%E8%A3%8F%20%E6%9C%88%E9%9D%A2%E3%81%A1%E3%81%BB%E3%83%BC",
    "月面ちほー": "https://gamerch.com/maimai/813771#outline__%E6%9C%88%E9%9D%A2%E3%81%A1%E3%81%BB%E3%83%BC",
    "東北ずん子ちほー": "https://gamerch.com/maimai/839192#TohokuZunko",
    "東方Project 博麗神社～春祭りちほー": "https://gamerch.com/maimai/534688#Toho_springfestival",
    "東方Project×アトレ秋葉原ちほー": "https://gamerch.com/maimai/533869#outline__東方Project×アトレ秋葉原ちほー",
    "東方Project×イロドリミドリちほー": "https://gamerch.com/maimai/797298#Toho_irodorimidori",
    "東方Project×オンゲキちほー": "https://gamerch.com/maimai/714449#Toho_Ongeki",
    "東方Projectちほー": "https://gamerch.com/maimai/533828#outline__東方Projectちほー",
    "東方Projectリバイバルちほー": "https://gamerch.com/maimai/533913#outline__東方Projectリバイバルちほー",
    "東方Projectリバイバルちほー2": "https://gamerch.com/maimai/533946#outline__東方Projectリバイバルちほー2",
    "東方ダンマクカグラ ファンタジア・ロストちほー": "https://gamerch.com/maimai/871568#Toho_Danmaku2",
    "東方ダンマクカグラちほー": "https://gamerch.com/maimai/534104#Toho_Danmaku",
    "森羅万象ちほー": "https://gamerch.com/maimai/1014763#outline__%E6%A3%AE%E7%BE%85%E4%B8%87%E8%B1%A1%E3%81%A1%E3%81%BB%E3%83%BC",
    "樋口楓ちほー": "https://gamerch.com/maimai/714449#HiguchiKaede",
    "涼宮ハルヒちほー": "https://gamerch.com/maimai/1014763#outline__%E6%B6%BC%E5%AE%AE%E3%83%8F%E3%83%AB%E3%83%92%E3%81%A1%E3%81%BB%E3%83%BC",
    "炎炎ノ消防隊ちほー": "https://gamerch.com/maimai/533946#outline__炎炎ノ消防隊ちほー",
    "異世界おじさんちほー": "https://gamerch.com/maimai/839192#isekaiojisan",
    "異世界かるてっとちほー": "https://gamerch.com/maimai/533869#outline__異世界かるてっとちほー",
    "神椿市協奏中。ちほー": "https://gamerch.com/maimai/941805#outline__%E7%A5%9E%E6%A4%BF%E5%B8%82%E5%8D%94%E5%A5%8F%E4%B8%AD%E3%80%82%E3%81%A1%E3%81%BB%E3%83%BC",
    "結月ゆかりちほー": "https://gamerch.com/maimai/533828#outline__結月ゆかりちほー",
    "舞ヶ原シンセ研究会ちほー": "https://gamerch.com/maimai/534104#maigahara",
    "花譜ちほー": "https://gamerch.com/maimai/871568#kaf",
    "葬送のフリーレンちほー": "https://gamerch.com/maimai/910515#frieren",
    "那須どうぶつ王国ちほー": "https://gamerch.com/maimai/941805#outline__%E9%82%A3%E9%A0%88%E3%81%A9%E3%81%86%E3%81%B6%E3%81%A4%E7%8E%8B%E5%9B%BD%E3%81%A1%E3%81%BB%E3%83%BC",
    "都市伝説解体センターちほー": "https://gamerch.com/maimai/1014763#outline__%E9%83%BD%E5%B8%82%E4%BC%9D%E8%AA%AC%E8%A7%A3%E4%BD%93%E3%82%BB%E3%83%B3%E3%82%BF%E3%83%BC%E3%81%A1%E3%81%BB%E3%83%BC",
    "重音テトちほー": "https://gamerch.com/maimai/910515#teto",
    "電音部ちほー": "https://gamerch.com/maimai/714449#Denonbu",
    "青春ちほー": "https://gamerch.com/maimai/534028#outline__%E9%9D%92%E6%98%A5%E3%81%A1%E3%81%BB%E3%83%BC",
    "音楽的同位体　可不ちほー": "https://gamerch.com/maimai/797298#KAFU",
    "高天原ちほー": "https://gamerch.com/maimai/533907#outline__%E9%AB%98%E5%A4%A9%E5%8E%9F%E3%81%A1%E3%81%BB%E3%83%BC",
    "高天原ちほー2": "https://gamerch.com/maimai/533907#outline__%E9%AB%98%E5%A4%A9%E5%8E%9F%E3%81%A1%E3%81%BB%E3%83%BC2",
    "魔法おうこくちほー": "https://gamerch.com/maimai/533997#outline__%E9%AD%94%E6%B3%95%E3%81%8A%E3%81%86%E3%81%93%E3%81%8F%E3%81%A1%E3%81%BB%E3%83%BC",
    "＃コンパスちほー2": "https://gamerch.com/maimai/871568#compass2",
    "マサラダちほー": "https://gamerch.com/maimai/1014763#outline__%E3%83%9E%E3%82%B5%E3%83%A9%E3%83%80%E3%81%A1%E3%81%BB%E3%83%BC",
    "Rotaenoちほー": "https://gamerch.com/maimai/1014763#outline__Rotaeno%E3%81%A1%E3%81%BB%E3%83%BC",
    "野原ひろし 昼メシの流儀 ちほー": "https://gamerch.com/maimai/1039451#outline__%E9%87%8E%E5%8E%9F%E3%81%B2%E3%82%8D%E3%81%97%20%E6%98%BC%E3%83%A1%E3%82%B7%E3%81%AE%E6%B5%81%E5%84%80%20%E3%81%A1%E3%81%BB%E3%83%BC",
    "超かぐや姫！ちほー": "https://gamerch.com/maimai/1039451#outline__%E8%B6%85%E3%81%8B%E3%81%90%E3%82%84%E5%A7%AB%EF%BC%81%E3%81%A1%E3%81%BB%E3%83%BC",
    "Muse Dashちほー2": "https://gamerch.com/maimai/1039451#outline__Muse%20Dash%E3%81%A1%E3%81%BB%E3%83%BC2",
    "k4sen ＆ Diverse Systemちほー2": "https://gamerch.com/maimai/533627#outline__k4sen%20%EF%BC%86%20Diverse%20System%E3%81%A1%E3%81%BB%E3%83%BC2",
    "GRANRODEOちほー": "https://gamerch.com/maimai/533627#outline__GRANRODEO%E3%81%A1%E3%81%BB%E3%83%BC"
  };

  // ── 6.5 跨網域請求 (CORS Proxy) ──
  async function fetchGamerchPage(url) {
    const proxies = [
      u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
      u => `https://corsproxy.io/?${encodeURIComponent(u)}`
    ];
    let lastErr = null;
    for (const getProxyUrl of proxies) {
      try {
        const proxyUrl = getProxyUrl(url);
        const resp = await fetch(proxyUrl);
        if (resp.ok) return await resp.text();
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("無法透過 CORS 代理伺服器抓取資料");
  }

  // ── 資料庫載入 ──
  let chihoDatabase = null;
  async function loadChihoDatabase() {
    if (chihoDatabase) return chihoDatabase;
    try {
      const resp = await fetch('https://raw.githubusercontent.com/Thetom123/maiChiho/main/chiho_data.json?t=' + new Date().getTime());
      if (resp.ok) {
        chihoDatabase = await resp.json();
        console.log('[Chiho] 成功從 GitHub 載入地圖資料庫！');
        return chihoDatabase;
      } else {
        console.warn('[Chiho] 載入 GitHub 資料庫失敗，狀態碼:', resp.status);
      }
    } catch (e) {
      console.warn('[Chiho] 無法從 GitHub 載入地圖資料庫，將嘗試即時抓取 Gamerch Wiki:', e);
    }
    chihoDatabase = {};
    return chihoDatabase;
  }

  // 在背景預先載入資料庫
  loadChihoDatabase();

  async function fetchMapData(name) {
    const db = await loadChihoDatabase();

    // 優先在資料庫中匹配
    for (const key of Object.keys(db)) {
      if (isMatch(key, name)) {
        console.log(`[Chiho] 成功從資料庫中匹配地圖「${key}」！`);
        const data = db[key];
        data.source = 'GitHub 預編譯資料庫';
        return data;
      }
    }

    console.log(`[Chiho] 資料庫中找不到「${name}」，嘗試從 Gamerch 即時網頁抓取...`);
    let targetUrl = null;
    let targetKey = null;
    for (const key of Object.keys(G_CHIHO_MAP)) {
      if (isMatch(key, name)) {
        targetUrl = G_CHIHO_MAP[key];
        targetKey = key;
        break;
      }
    }

    if (!targetUrl) {
      console.log(`[Chiho] 「${name}」不在靜態地圖中，開始動態掃描 Gamerch 索引頁...`);
      const indices = [
        "https://gamerch.com/maimai/533950",
        "https://gamerch.com/maimai/533627"
      ];
      for (const idxUrl of indices) {
        try {
          const html = await fetchGamerchPage(idxUrl);
          const doc = new DOMParser().parseFromString(html, 'text/html');
          for (const a of doc.querySelectorAll('a')) {
            const linkText = a.textContent.trim();
            if (isMatch(linkText, name)) {
              let href = a.getAttribute('href') || '';
              if (href) {
                if (!href.startsWith('http')) {
                  href = "https://gamerch.com" + href;
                }
                targetUrl = href.replace('/entry/', '/');
                targetKey = linkText;
                break;
              }
            }
          }
          if (targetUrl) break;
        } catch (e) {
          console.warn(`[Chiho] 掃描索引頁 ${idxUrl} 失敗:`, e);
        }
      }
    }

    if (!targetUrl) {
      console.warn(`[Chiho] 無法在 Gamerch 找到「${name}」的頁面連結`);
      return null;
    }

    const hashIdx = targetUrl.indexOf('#');
    const basePageUrl = hashIdx !== -1 ? targetUrl.slice(0, hashIdx) : targetUrl;
    const hash = hashIdx !== -1 ? targetUrl.slice(hashIdx + 1) : '';

    console.log(`[Chiho] 正在抓取 Gamerch 頁面: ${basePageUrl} (Hash: ${hash})`);
    try {
      const html = await fetchGamerchPage(basePageUrl);
      const data = parseMap(html, name, hash);
      if (data && data.rewards.length > 0) {
        data.source = `Gamerch Wiki (${targetKey || name})`;
        return data;
      }
    } catch (e) {
      console.error(`[Chiho] 抓取頁面 ${basePageUrl} 失敗:`, e);
    }
    return null;
  }

  // ── 7. 解析 Gamerch HTML ──

  function parseMap(html, target, hash) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const headings = doc.querySelectorAll('h2, h3, h4');

    let found = null;

    if (hash) {
      try {
        const decodedHash = decodeURIComponent(hash);
        let el = doc.getElementById(hash) || doc.getElementById(decodedHash) || doc.querySelector(`[id*="${decodedHash}"]`);
        if (el) {
          if (['H2', 'H3', 'H4'].includes(el.tagName)) {
            found = el;
          } else {
            found = el.querySelector('h2, h3, h4') || el.closest('h2, h3, h4');
          }
        }
      } catch (e) { console.warn("[Chiho] 錨點解析失敗:", e); }
    }

    if (!found) {
      for (const h of headings) {
        if (isMatch(h.textContent, target)) {
          found = h;
          break;
        }
      }
    }

    if (!found) {
      const tables = doc.querySelectorAll('table');
      if (tables.length === 1) {
        const rewards = parseTable(tables[0]);
        if (rewards.length) return { mapName: target, rewards };
      }
      return null;
    }

    const rewards = [];
    let el = found.nextElementSibling;
    while (el) {
      if (el.tagName === found.tagName || el.tagName === 'H2' || el.tagName === 'H1') {
        break;
      }

      const tables = el.tagName === 'TABLE' ? [el] : [...(el.querySelectorAll?.('table') || [])];
      for (const t of tables) {
        if (isValidDistanceTable(t)) {
          rewards.push(...parseTable(t));
        }
      }

      if (rewards.length > 0) break;
      el = el.nextElementSibling;
    }

    return rewards.length ? { mapName: target, rewards } : null;
  }

  function isValidDistanceTable(table) {
    const firstRow = table.querySelector('tr');
    if (!firstRow) return false;
    const text = firstRow.textContent;
    return text.includes('距離') && text.includes('報酬');
  }

  // ── 8. 解析距離表格（新 4 欄格式） ──

  function parseTable(table) {
    const rows = table.querySelectorAll('tr');
    if (rows.length < 2) return [];

    // 計算表格最大列數
    let maxCols = 0;
    rows.forEach(row => {
      let cols = 0;
      row.querySelectorAll('th, td').forEach(cell => {
        cols += parseInt(cell.getAttribute('colspan') || '1', 10);
      });
      if (cols > maxCols) maxCols = cols;
    });

    if (maxCols === 0) return [];

    // 初始化與填充 2D 網格以攤平 rowspan/colspan
    const grid = [];
    for (let r = 0; r < rows.length; r++) {
      grid.push(new Array(maxCols).fill(null));
    }

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const cells = rows[rIdx].querySelectorAll('th, td');
      let cIdx = 0;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        while (cIdx < maxCols && grid[rIdx][cIdx] !== null) {
          cIdx++;
        }
        if (cIdx >= maxCols) break;

        const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10);
        const colspan = parseInt(cell.getAttribute('colspan') || '1', 10);

        for (let r = 0; r < rowspan; r++) {
          for (let c = 0; c < colspan; c++) {
            if (rIdx + r < rows.length && cIdx + c < maxCols) {
              grid[rIdx + r][cIdx + c] = cell;
            }
          }
        }
        cIdx += colspan;
      }
    }

    // 讀取 header 資訊
    const headers = grid[0].map(cell => cell ? cell.textContent.trim().toLowerCase() : '');

    let cumIdx = headers.findIndex(h => h.includes('km'));
    if (cumIdx === -1) {
      cumIdx = headers.findIndex(h => h.includes('距離') || h.includes('累計'));
    }

    let typeIdx = headers.findIndex(h => h.includes('種類'));
    let rewardIdx = headers.findIndex(h => h === '報酬' || h.includes('解禁') || h.includes('要素'));
    if (rewardIdx === -1) {
      rewardIdx = headers.findIndex(h => h.includes('報酬') && !h.includes('種類'));
    }

    if (cumIdx === -1) cumIdx = 0;
    if (typeIdx === -1) typeIdx = 1;
    if (rewardIdx === -1) rewardIdx = 2;

    const parsedRewards = [];
    let seq = 1;
    for (let rIdx = 1; rIdx < rows.length; rIdx++) {
      const rowCells = grid[rIdx];
      const cumCell = rowCells[cum_idx = cumIdx]; // match exact indexes
      const typeCell = typeIdx !== -1 ? rowCells[typeIdx] : null;
      const rewardCell = rowCells[rewardIdx];

      if (!cumCell || !rewardCell) continue;

      const cumVal = cumCell.textContent.trim();
      const typeVal = typeCell ? typeCell.textContent.trim() : '';
      const rewardVal = rewardCell.textContent.trim();

      const cum = pKm(cumVal);
      if (!isNaN(cum) && cum >= 0) {
        const cleanReward = rewardVal.replace(/—/g, '').trim();
        if (!cleanReward) continue;

        parsedRewards.push({
          no: seq,
          cumulative: cum,
          type: typeVal,
          name: cleanReward
        });
        seq++;
      }
    }
    return parsedRewards;
  }

  // ── 9. UI 渲染 ──

  function refreshUI() {
    if (!activeMapData) return;

    let searchKm = parseInt(document.getElementById('chiho-km-input').value, 10) || 0;
    if (window.location.href.includes('eventMapLogDetail') && searchKm === 0) {
      let lastCompletedDomIdx = -1;
      for (let idx = rewardBlocks.length - 1; idx >= 0; idx--) {
        if (completedIndices.has(idx)) {
          lastCompletedDomIdx = idx;
          break;
        }
      }

      if (lastCompletedDomIdx !== -1) {
        const tempProcessed = [...activeMapData.rewards].sort((a, b) => a.cumulative - b.cumulative);
        const tempMap = alignRewardsToBlocks(tempProcessed, rewardBlocks);
        let targetWikiIdx = -1;
        for (let i = 0; i < tempMap.length; i++) {
          if (tempMap[i] === lastCompletedDomIdx) {
            targetWikiIdx = i;
            break;
          }
        }
        if (targetWikiIdx !== -1) {
          searchKm = tempProcessed[targetWikiIdx].cumulative;
          const kmInput = document.getElementById('chiho-km-input');
          if (kmInput) kmInput.value = searchKm;
        }
      }
    }

    const resultDiv = document.getElementById('chiho-result');

    activeMapData.rewards.sort((a, b) => a.cumulative - b.cumulative);

    const processedRewards = activeMapData.rewards;
    const wikiToDomMap = alignRewardsToBlocks(processedRewards, rewardBlocks);

    let nextIdx = -1;
    for (let i = 0; i < processedRewards.length; i++) {
      const itemDone = isRewardDone(i, processedRewards[i].cumulative, searchKm, wikiToDomMap[i]);
      if (!itemDone) {
        nextIdx = i;
        break;
      }
    }

    displayResults(processedRewards, searchKm, resultDiv, completedIndices, nextIdx, wikiToDomMap);
    injectToPage(processedRewards, searchKm, completedIndices, nextIdx, wikiToDomMap);
  }

  // ── 10. 面板列表 HTML 生成 ──

  function displayResults(processedRewards, km, container, completedIndices, nextIdx, wikiToDomMap) {
    const done = nextIdx === -1 ? processedRewards.length : nextIdx;
    const maxCum = processedRewards[processedRewards.length - 1]?.cumulative || 1;
    const pct = Math.min(100, (km / maxCum) * 100);

    let h = `
      <div style="background:rgba(34,197,94,0.08); border:1px solid rgba(34,197,94,0.18); border-radius:8px; padding:8px 12px; margin-bottom:10px; display:flex; align-items:center; gap:6px;">
        <span>✅</span><span style="color:#86efac; font-size:12px;">來源：<b>${activeMapData.source}</b>（共 ${processedRewards.length} 個獎勵）</span>
      </div>
      <div style="background:rgba(99,102,241,0.06); border:1px solid rgba(99,102,241,0.12); border-radius:10px; padding:10px 14px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
          <span style="font-size:11px; color:#64748b;">總進度</span>
          <span style="font-size:12px; color:#818cf8; font-weight:600;">${done}/${processedRewards.length} 已達成 · ${pct.toFixed(1)}%</span>
        </div>
        <div style="height:5px; background:rgba(99,102,241,0.12); border-radius:3px; overflow:hidden;">
          <div style="height:100%; width:${pct}%; background:#6366f1; border-radius:3px;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:10px; color:#475569;">
          <span>${km.toLocaleString()} Km</span><span>${maxCum.toLocaleString()} Km</span>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; padding:0 4px;">
        <span style="font-size:11px; color:#94a3b8; font-weight:600;">🗺️ 地圖獎勵與距離列表</span>
      </div>

      <div style="border-radius:10px; overflow:hidden; border:1px solid rgba(99,102,241,0.1); background:rgba(15,23,42,0.3);">
    `;

    processedRewards.forEach((r, i) => {
      const rem = r.cumulative - km;
      const isDone = isRewardDone(i, r.cumulative, km, wikiToDomMap ? wikiToDomMap[i] : i);
      const isNext = i === nextIdx;
      const prevCum = i > 0 ? processedRewards[i - 1].cumulative : 0;
      const seg = r.cumulative - prevCum;
      const segDone = Math.max(0, Math.min(seg, km - prevCum));
      const segPct = seg > 0 ? Math.min(100, (segDone / seg) * 100) : (isDone ? 100 : 0);
      const bg = isDone ? 'rgba(34,197,94,0.05)' : isNext ? 'rgba(251,191,36,0.05)' : 'rgba(15,23,42,0.3)';
      const bl = isDone ? '#22c55e' : isNext ? '#fbbf24' : 'transparent';
      const pc = isDone ? '#22c55e' : isNext ? '#fbbf24' : '#6366f1';
      const icon = isDone ? '✅' : isNext ? '🎯' : '⏳';
      const chihoCalcUrl = `https://xydesu.github.io/chiho-calculator/?target=${rem}`;
      const remT = isDone ? '<span style="color:#22c55e;font-weight:600;font-size:11px;">已達成</span>'
        : `<a href="${chihoCalcUrl}" target="_blank" style="color:${isNext ? '#fbbf24' : '#94a3b8'};font-weight:${isNext ? '600' : '400'};font-size:${isNext ? '13px' : '11px'};text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">${rem.toLocaleString()} km</a>`;
      const typeLabel = r.type ? `${escapeHtml(r.type)} ` : '';
      const isSong = isSongReward(r.type);
      const nameHtml = isSong
        ? `<span style="font-size:12px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;"><a href="${getYoutubeSearchUrl(r.name)}" target="_blank" rel="noopener noreferrer" style="color:#e2e8f0; text-decoration:none; cursor:pointer;" onmouseover="this.style.textDecoration='underline';this.style.color='#93c5fd'" onmouseout="this.style.textDecoration='none';this.style.color='#e2e8f0'" title="在 YouTube 搜尋：maimai ${escapeHtml(r.name)}">${escapeHtml(r.name)}</a></span>`
        : `<span style="font-size:12px; color:#e2e8f0; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</span>`;

      h += `<div style="padding:8px 12px; background:${bg}; border-left:3px solid ${bl}; border-bottom:1px solid rgba(99,102,241,0.06); display:flex; align-items:center; gap:8px;">
        <span style="font-size:13px; width:20px; text-align:center;">${icon}</span>
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:baseline; gap:5px; margin-bottom:2px;">
            <span style="font-size:10px; color:#475569; width:24px;">No.${r.no || i + 1}</span>
            ${nameHtml}
            <span style="font-size:10px; color:#64748b; flex-shrink:0;">${typeLabel}@ ${r.cumulative.toLocaleString()} km</span>
          </div>
          <div style="height:3px; background:rgba(99,102,241,0.1); border-radius:2px; overflow:hidden;">
            <div style="height:100%; width:${segPct}%; background:${pc}; border-radius:2px;"></div>
          </div>
        </div>
        <div style="min-width:65px; text-align:right;">${remT}</div>
      </div>`;
    });

    h += '</div>';
    container.innerHTML = h;
  }

  // ── 11. 在獎勵圖標下方注入距離標籤 ──

  function injectToPage(processedRewards, km, completedIndices, nextIdx, wikiToDomMap) {
    document.querySelectorAll('.chiho-dist-lbl').forEach(el => el.remove());

    const blocks = document.querySelectorAll('.see_through_area .basic_block');
    if (!blocks.length || !processedRewards.length) return;

    // 清除先前綁定的 YouTube 連結狀態
    blocks.forEach(block => {
      delete block.dataset.chihoYtUrl;
      if (block.dataset.chihoYtBound) {
        block.style.cursor = '';
        block.removeAttribute('title');
      }
    });

    for (let i = 0; i < processedRewards.length; i++) {
      const domIdx = wikiToDomMap ? wikiToDomMap[i] : i;
      if (domIdx === undefined || domIdx === -1 || domIdx >= blocks.length) {
        continue;
      }
      const block = blocks[domIdx];

      // 移除 GET / NEXT 圖標
      block.querySelectorAll('.mapdetail_bonus_icon').forEach(img => img.remove());

      const r = processedRewards[i];
      const rem = r.cumulative - km;

      // 歌曲類圖標點擊跳轉 YouTube 搜尋
      if (isSongReward(r.type)) {
        block.dataset.chihoYtUrl = getYoutubeSearchUrl(r.name);
        block.style.cursor = 'pointer';
        block.title = `點擊在 YouTube 搜尋：maimai ${r.name}`;
        if (!block.dataset.chihoYtBound) {
          block.dataset.chihoYtBound = '1';
          block.addEventListener('click', (e) => {
            if (e.target.closest('.chiho-dist-lbl')) return;
            const url = block.dataset.chihoYtUrl;
            if (url) window.open(url, '_blank', 'noopener,noreferrer');
          });
        }
      }

      const lbl = document.createElement('div');
      lbl.className = 'chiho-dist-lbl';

      const isDone = isRewardDone(i, r.cumulative, km, domIdx);

      if (isDone) {
        lbl.style.cssText = `
          text-align:center; font-size:10px; line-height:1.3;
          color:#fff; background:#22c55e;
          border-radius:6px; padding:3px 6px; margin-top:4px;
          font-weight:700; text-shadow:0 1px 2px rgba(0,0,0,0.3);
          box-shadow:0 2px 6px rgba(34,197,94,0.3);
        `;
        lbl.textContent = '✅ 已達成';
      } else {
        const isNext = i === nextIdx;
        lbl.style.cssText = `
          text-align:center; font-size:10px; line-height:1.3;
          color:#fff; background:#f59e0b;
          border-radius:6px; padding:3px 6px; margin-top:4px;
          font-weight:700; text-shadow:0 1px 2px rgba(0,0,0,0.3);
          box-shadow:0 2px 6px rgba(245,158,11,0.3);
        `;
        const chihoCalcUrl = `https://xydesu.github.io/chiho-calculator/?target=${rem}`;
        const linkStyle = 'color:#fff;text-decoration:none;';
        lbl.innerHTML = isNext
          ? `🎯 剩 <a href="${chihoCalcUrl}" target="_blank" style="${linkStyle}">${rem.toLocaleString()} km</a>`
          : `剩 <a href="${chihoCalcUrl}" target="_blank" style="${linkStyle}">${rem.toLocaleString()} km</a>`;
      }

      block.appendChild(lbl);
    }

    console.log(`[Chiho] ✅ 已在獎勵圖標下方注入距離標籤，並移除了 GET/NEXT 圖標`);
  }

  // ── 12. 自動查詢 ──
  if (mapName) {
    setTimeout(() => document.getElementById('chiho-search-btn')?.click(), 300);
  }

})();

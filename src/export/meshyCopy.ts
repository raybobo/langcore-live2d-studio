import type { Locale } from '../i18n/translations';
import type { RigCheckId } from './glbRigCheck';
import type { MeshyTaskStatus } from './meshyClient';

export interface MeshyCopy {
  title: string;
  intro: string;
  keyLabel: string;
  keyRemember: string;
  keyForget: string;
  keyGet: string;
  keyNote: string;
  imageLabel: string;
  imageChoose: string;
  imageHint: string;
  imageTypeError: string;
  imageSizeError: string;
  imageMeta: (kib: number, sha: string) => string;
  rights: string;
  aPose: string;
  review: string;
  back: string;
  close: string;
  confirmTitle: string;
  confirmWhat: string;
  cost: (credits: number, balance: number | null) => string;
  retention: (days: number) => string;
  cancelNote: string;
  send: (credits: number) => string;
  status: Record<MeshyTaskStatus, string>;
  stepMesh: string;
  stepRig: string;
  cancel: string;
  cancelledRefund: string;
  cancelRunning: string;
  discardedLater: string;
  resultMesh: string;
  resultRig: string;
  downloadMesh: string;
  downloadRigged: string;
  downloadWalk: string;
  downloadRun: string;
  downloadFbx: string;
  downloadInfo: string;
  spent: (credits: number) => string;
  expires: (date: string) => string;
  rigTitle: string;
  rigHeight: string;
  rigSkeleton: string;
  rigReview: string;
  deleteNow: string;
  deleted: string;
  openTasks: string;
  openTaskShow: string;
  openTaskDelete: string;
  checkTitle: string;
  checkHint: string;
  checkChoose: string;
  checkOk: string;
  checkFail: string;
  checkIds: Record<RigCheckId, string>;
  errUnauthorized: string;
  errCredits: string;
  errBusy: string;
  errFailed: (message: string) => string;
}

const checkIdsEn: Record<RigCheckId, string> = {
  container: 'GLB file',
  skin: 'Skin',
  joints: 'Humanoid joints',
  bindMatrices: 'Bind matrices',
  weights: 'Vertex weights',
  triangles: 'Triangles',
  height: 'Height',
  animation: 'Animation',
  texture: 'Texture',
};

export const MESHY_COPY: Record<Locale, MeshyCopy> = {
  en: {
    title: '3D export (Meshy)',
    intro: 'Uses your own Meshy key (Pro plan). Nothing is sent until you confirm.',
    keyLabel: 'Meshy API key',
    keyRemember: 'Remember on this device',
    keyForget: 'Forget key',
    keyGet: 'Get a key',
    keyNote: 'Sent only to api.meshy.ai.',
    imageLabel: 'Character image',
    imageChoose: 'Choose image…',
    imageHint: 'Full body, front view, plain background. PNG, JPEG or WebP, up to 20 MB.',
    imageTypeError: 'Use a PNG, JPEG or WebP image.',
    imageSizeError: 'The image is over 20 MB. Choose a smaller file; it is never recompressed.',
    imageMeta: (kib, sha) => `${kib} KiB · SHA-256 ${sha.slice(0, 16)}…`,
    rights: 'I own this art or may make 3D derivatives of it.',
    aPose: 'A-pose (better for rigging)',
    review: 'Review…',
    back: 'Back',
    close: 'Close',
    confirmTitle: 'Send this image to Meshy?',
    confirmWhat: 'Only this image goes to api.meshy.ai, once.',
    cost: (c, b) => (b === null ? `Cost: ${c} credits` : `Cost: ${c} credits (balance ${b})`),
    retention: (d) => `Meshy keeps the result ${d} days.`,
    cancelNote: 'Cancel refunds only while queued.',
    send: (c) => `Send (${c} credits)`,
    status: { PENDING: 'Queued', IN_PROGRESS: 'Generating', SUCCEEDED: 'Done', FAILED: 'Failed', CANCELED: 'Cancelled' },
    stepMesh: '3D model',
    stepRig: 'Auto-rig',
    cancel: 'Cancel',
    cancelledRefund: 'Cancelled before it started. Meshy refunds the credits.',
    cancelRunning: 'Meshy cannot stop a running task, so the credits are spent. This panel deletes the result once it finishes, or the next time you open the panel.',
    discardedLater: 'The cancelled task finished and was deleted from Meshy.',
    resultMesh: '3D model ready',
    resultRig: 'Rig ready',
    downloadMesh: 'Model (.glb)',
    downloadRigged: 'Rigged (.glb)',
    downloadWalk: 'Walk (.glb)',
    downloadRun: 'Run (.glb)',
    downloadFbx: 'Rigged (.fbx)',
    downloadInfo: 'Export info (.json)',
    spent: (c) => `Charged: ${c} credits`,
    expires: (d) => `Meshy deletes it on ${d}`,
    rigTitle: 'Auto-rig (optional)',
    rigHeight: 'Height (m)',
    rigSkeleton: 'Skeleton',
    rigReview: 'Rig it…',
    deleteNow: 'Delete from Meshy now',
    deleted: 'Deleted from Meshy.',
    openTasks: 'Your tasks still on Meshy',
    openTaskShow: 'Show',
    openTaskDelete: 'Delete',
    checkTitle: 'Check a rigged GLB',
    checkHint: 'Runs locally. Nothing is uploaded.',
    checkChoose: 'Choose .glb…',
    checkOk: 'All checks passed',
    checkFail: 'Some checks failed',
    checkIds: checkIdsEn,
    errUnauthorized: 'Meshy rejected the key. Check it, or create a new one.',
    errCredits: 'Not enough credits on this Meshy account.',
    errBusy: 'Too many tasks are running on this Meshy account. Wait for one to finish.',
    errFailed: (m) => `Meshy error: ${m}`,
  },
  'zh-CN': {
    title: '3D 导出（Meshy）',
    intro: '使用你自己的 Meshy Key（需 Pro 套餐）。确认前不发送任何东西。',
    keyLabel: 'Meshy API Key',
    keyRemember: '在本设备记住',
    keyForget: '清除 Key',
    keyGet: '获取 Key',
    keyNote: 'Key 只发给 api.meshy.ai。',
    imageLabel: '角色图片',
    imageChoose: '选择图片…',
    imageHint: '全身、正面、纯色背景。PNG / JPEG / WebP，≤ 20 MB。',
    imageTypeError: '请使用 PNG、JPEG 或 WebP 图片。',
    imageSizeError: '图片超过 20 MB。请换一个更小的文件；本工具不会重新压缩。',
    imageMeta: (kib, sha) => `${kib} KiB · SHA-256 ${sha.slice(0, 16)}…`,
    rights: '我拥有这张图的版权，或有权制作 3D 衍生作品。',
    aPose: 'A 字姿势（更适合绑骨）',
    review: '检查并确认…',
    back: '返回',
    close: '关闭',
    confirmTitle: '把这张图发送给 Meshy？',
    confirmWhat: '只把这张图发一次到 api.meshy.ai。',
    cost: (c, b) => (b === null ? `费用：${c} 积分` : `费用：${c} 积分（余额 ${b}）`),
    retention: (d) => `Meshy 保留结果 ${d} 天。`,
    cancelNote: '只有排队中取消才退积分。',
    send: (c) => `发送（${c} 积分）`,
    status: { PENDING: '排队中', IN_PROGRESS: '生成中', SUCCEEDED: '完成', FAILED: '失败', CANCELED: '已取消' },
    stepMesh: '3D 模型',
    stepRig: '自动绑骨',
    cancel: '取消',
    cancelledRefund: '已在开始前取消，Meshy 会退回积分。',
    cancelRunning: 'Meshy 无法中止进行中的任务，积分已扣除。任务结束后，本面板会删除结果；若面板已关闭，下次打开时删除。',
    discardedLater: '已取消的任务已结束，并已从 Meshy 删除。',
    resultMesh: '3D 模型已生成',
    resultRig: '绑骨完成',
    downloadMesh: '模型 (.glb)',
    downloadRigged: '已绑骨 (.glb)',
    downloadWalk: '走路 (.glb)',
    downloadRun: '跑步 (.glb)',
    downloadFbx: '已绑骨 (.fbx)',
    downloadInfo: '导出信息 (.json)',
    spent: (c) => `实际扣除：${c} 积分`,
    expires: (d) => `Meshy 将于 ${d} 删除`,
    rigTitle: '自动绑骨（可选）',
    rigHeight: '身高（米）',
    rigSkeleton: '骨架',
    rigReview: '绑骨…',
    deleteNow: '立即从 Meshy 删除',
    deleted: '已从 Meshy 删除。',
    openTasks: '仍在 Meshy 上的任务',
    openTaskShow: '查看',
    openTaskDelete: '删除',
    checkTitle: '检查已绑骨的 GLB',
    checkHint: '在本地检查，不上传。',
    checkChoose: '选择 .glb…',
    checkOk: '全部检查通过',
    checkFail: '部分检查未通过',
    checkIds: {
      container: 'GLB 文件', skin: '蒙皮', joints: '人形关节', bindMatrices: '绑定矩阵',
      weights: '顶点权重', triangles: '三角面', height: '身高', animation: '动画', texture: '贴图',
    },
    errUnauthorized: 'Meshy 拒绝了这个 Key。请检查，或新建一个。',
    errCredits: '这个 Meshy 账号积分不足。',
    errBusy: '这个 Meshy 账号同时运行的任务太多。请等其中一个完成。',
    errFailed: (m) => `Meshy 报错：${m}`,
  },
  'zh-TW': {
    title: '3D 匯出（Meshy）',
    intro: '使用你自己的 Meshy Key（需 Pro 方案）。確認前不傳送任何東西。',
    keyLabel: 'Meshy API Key',
    keyRemember: '在此裝置記住',
    keyForget: '清除 Key',
    keyGet: '取得 Key',
    keyNote: 'Key 只傳給 api.meshy.ai。',
    imageLabel: '角色圖片',
    imageChoose: '選擇圖片…',
    imageHint: '全身、正面、純色背景。PNG / JPEG / WebP，≤ 20 MB。',
    imageTypeError: '請使用 PNG、JPEG 或 WebP 圖片。',
    imageSizeError: '圖片超過 20 MB。請換一個較小的檔案；本工具不會重新壓縮。',
    imageMeta: (kib, sha) => `${kib} KiB · SHA-256 ${sha.slice(0, 16)}…`,
    rights: '我擁有這張圖的著作權，或有權製作 3D 衍生作品。',
    aPose: 'A 字姿勢（更適合綁骨）',
    review: '檢查並確認…',
    back: '返回',
    close: '關閉',
    confirmTitle: '把這張圖傳送給 Meshy？',
    confirmWhat: '只把這張圖傳一次到 api.meshy.ai。',
    cost: (c, b) => (b === null ? `費用：${c} 點` : `費用：${c} 點（餘額 ${b}）`),
    retention: (d) => `Meshy 保留結果 ${d} 天。`,
    cancelNote: '只有排隊中取消才退點數。',
    send: (c) => `傳送（${c} 點）`,
    status: { PENDING: '排隊中', IN_PROGRESS: '生成中', SUCCEEDED: '完成', FAILED: '失敗', CANCELED: '已取消' },
    stepMesh: '3D 模型',
    stepRig: '自動綁骨',
    cancel: '取消',
    cancelledRefund: '已在開始前取消，Meshy 會退回點數。',
    cancelRunning: 'Meshy 無法中止進行中的任務，點數已扣除。任務結束後，本面板會刪除結果；若面板已關閉，下次開啟時刪除。',
    discardedLater: '已取消的任務已結束，並已從 Meshy 刪除。',
    resultMesh: '3D 模型已生成',
    resultRig: '綁骨完成',
    downloadMesh: '模型 (.glb)',
    downloadRigged: '已綁骨 (.glb)',
    downloadWalk: '走路 (.glb)',
    downloadRun: '跑步 (.glb)',
    downloadFbx: '已綁骨 (.fbx)',
    downloadInfo: '匯出資訊 (.json)',
    spent: (c) => `實際扣除：${c} 點`,
    expires: (d) => `Meshy 將於 ${d} 刪除`,
    rigTitle: '自動綁骨（可選）',
    rigHeight: '身高（公尺）',
    rigSkeleton: '骨架',
    rigReview: '綁骨…',
    deleteNow: '立即從 Meshy 刪除',
    deleted: '已從 Meshy 刪除。',
    openTasks: '仍在 Meshy 上的任務',
    openTaskShow: '查看',
    openTaskDelete: '刪除',
    checkTitle: '檢查已綁骨的 GLB',
    checkHint: '在本機檢查，不上傳。',
    checkChoose: '選擇 .glb…',
    checkOk: '全部檢查通過',
    checkFail: '部分檢查未通過',
    checkIds: {
      container: 'GLB 檔案', skin: '蒙皮', joints: '人形關節', bindMatrices: '綁定矩陣',
      weights: '頂點權重', triangles: '三角面', height: '身高', animation: '動畫', texture: '貼圖',
    },
    errUnauthorized: 'Meshy 拒絕了這個 Key。請檢查，或新建一個。',
    errCredits: '這個 Meshy 帳號點數不足。',
    errBusy: '這個 Meshy 帳號同時執行的任務太多。請等其中一個完成。',
    errFailed: (m) => `Meshy 錯誤：${m}`,
  },
  ja: {
    title: '3D 書き出し（Meshy）',
    intro: '自分の Meshy キー（Pro プラン）を使います。確認するまで何も送信しません。',
    keyLabel: 'Meshy API キー',
    keyRemember: 'このデバイスに保存',
    keyForget: 'キーを削除',
    keyGet: 'キーを取得',
    keyNote: 'キーは api.meshy.ai にだけ送られます。',
    imageLabel: 'キャラクター画像',
    imageChoose: '画像を選択…',
    imageHint: '全身・正面・無地の背景。PNG / JPEG / WebP、20 MB まで。',
    imageTypeError: 'PNG、JPEG、WebP の画像を使ってください。',
    imageSizeError: '画像が 20 MB を超えています。小さいファイルを選んでください（再圧縮はしません）。',
    imageMeta: (kib, sha) => `${kib} KiB · SHA-256 ${sha.slice(0, 16)}…`,
    rights: 'このアートの権利を持っている、または 3D 二次創作の許可があります。',
    aPose: 'A ポーズ（リギング向き）',
    review: '確認へ…',
    back: '戻る',
    close: '閉じる',
    confirmTitle: 'この画像を Meshy に送信しますか？',
    confirmWhat: 'この画像だけを api.meshy.ai に 1 回送ります。',
    cost: (c, b) => (b === null ? `費用：${c} クレジット` : `費用：${c} クレジット（残高 ${b}）`),
    retention: (d) => `Meshy は結果を ${d} 日間保持します。`,
    cancelNote: '返金されるのは待機中のキャンセルだけです。',
    send: (c) => `送信（${c} クレジット）`,
    status: { PENDING: '待機中', IN_PROGRESS: '生成中', SUCCEEDED: '完了', FAILED: '失敗', CANCELED: 'キャンセル済み' },
    stepMesh: '3D モデル',
    stepRig: '自動リギング',
    cancel: 'キャンセル',
    cancelledRefund: '開始前にキャンセルしました。Meshy がクレジットを返金します。',
    cancelRunning: '実行中のタスクは Meshy でも止められないため、クレジットは消費されます。完了後にこのパネルが結果を削除します（閉じていた場合は次に開いたとき）。',
    discardedLater: 'キャンセルしたタスクが完了し、Meshy から削除しました。',
    resultMesh: '3D モデルが完成しました',
    resultRig: 'リギングが完了しました',
    downloadMesh: 'モデル (.glb)',
    downloadRigged: 'リギング済み (.glb)',
    downloadWalk: '歩き (.glb)',
    downloadRun: '走り (.glb)',
    downloadFbx: 'リギング済み (.fbx)',
    downloadInfo: '書き出し情報 (.json)',
    spent: (c) => `消費：${c} クレジット`,
    expires: (d) => `Meshy は ${d} に削除します`,
    rigTitle: '自動リギング（任意）',
    rigHeight: '身長（m）',
    rigSkeleton: 'スケルトン',
    rigReview: 'リギングへ…',
    deleteNow: '今すぐ Meshy から削除',
    deleted: 'Meshy から削除しました。',
    openTasks: 'Meshy に残っているタスク',
    openTaskShow: '表示',
    openTaskDelete: '削除',
    checkTitle: 'リギング済み GLB を検査',
    checkHint: 'ローカルで検査します。アップロードしません。',
    checkChoose: '.glb を選択…',
    checkOk: 'すべての検査に合格',
    checkFail: '一部の検査が不合格',
    checkIds: {
      container: 'GLB ファイル', skin: 'スキン', joints: '人型ジョイント', bindMatrices: 'バインド行列',
      weights: '頂点ウェイト', triangles: '三角形', height: '身長', animation: 'アニメーション', texture: 'テクスチャ',
    },
    errUnauthorized: 'Meshy がキーを拒否しました。確認するか、新しいキーを作成してください。',
    errCredits: 'この Meshy アカウントのクレジットが足りません。',
    errBusy: 'この Meshy アカウントで実行中のタスクが多すぎます。どれかが終わるまで待ってください。',
    errFailed: (m) => `Meshy エラー：${m}`,
  },
  ko: {
    title: '3D 내보내기 (Meshy)',
    intro: '내 Meshy 키(Pro 요금제)를 사용합니다. 확인 전에는 아무것도 보내지 않습니다.',
    keyLabel: 'Meshy API 키',
    keyRemember: '이 기기에 저장',
    keyForget: '키 지우기',
    keyGet: '키 받기',
    keyNote: '키는 api.meshy.ai로만 전송됩니다.',
    imageLabel: '캐릭터 이미지',
    imageChoose: '이미지 선택…',
    imageHint: '전신, 정면, 단색 배경. PNG / JPEG / WebP, 최대 20 MB.',
    imageTypeError: 'PNG, JPEG, WebP 이미지를 사용하세요.',
    imageSizeError: '이미지가 20 MB를 넘습니다. 더 작은 파일을 고르세요(다시 압축하지 않습니다).',
    imageMeta: (kib, sha) => `${kib} KiB · SHA-256 ${sha.slice(0, 16)}…`,
    rights: '이 아트의 권리가 있거나 3D 2차 창작 허가를 받았습니다.',
    aPose: 'A 포즈 (리깅에 유리)',
    review: '확인…',
    back: '뒤로',
    close: '닫기',
    confirmTitle: '이 이미지를 Meshy로 보낼까요?',
    confirmWhat: '이 이미지만 api.meshy.ai로 한 번 보냅니다.',
    cost: (c, b) => (b === null ? `비용: ${c} 크레딧` : `비용: ${c} 크레딧 (잔액 ${b})`),
    retention: (d) => `Meshy는 결과를 ${d}일 동안 보관합니다.`,
    cancelNote: '대기 중에 취소할 때만 환불됩니다.',
    send: (c) => `보내기 (${c} 크레딧)`,
    status: { PENDING: '대기 중', IN_PROGRESS: '생성 중', SUCCEEDED: '완료', FAILED: '실패', CANCELED: '취소됨' },
    stepMesh: '3D 모델',
    stepRig: '자동 리깅',
    cancel: '취소',
    cancelledRefund: '시작 전에 취소했습니다. Meshy가 크레딧을 환불합니다.',
    cancelRunning: '실행 중인 작업은 Meshy도 멈출 수 없어 크레딧이 사용됩니다. 끝나면 이 패널이 결과를 삭제합니다(패널을 닫았다면 다음에 열 때).',
    discardedLater: '취소한 작업이 끝나서 Meshy에서 삭제했습니다.',
    resultMesh: '3D 모델 완성',
    resultRig: '리깅 완료',
    downloadMesh: '모델 (.glb)',
    downloadRigged: '리깅됨 (.glb)',
    downloadWalk: '걷기 (.glb)',
    downloadRun: '달리기 (.glb)',
    downloadFbx: '리깅됨 (.fbx)',
    downloadInfo: '내보내기 정보 (.json)',
    spent: (c) => `사용: ${c} 크레딧`,
    expires: (d) => `Meshy가 ${d}에 삭제합니다`,
    rigTitle: '자동 리깅 (선택)',
    rigHeight: '키 (m)',
    rigSkeleton: '스켈레톤',
    rigReview: '리깅…',
    deleteNow: '지금 Meshy에서 삭제',
    deleted: 'Meshy에서 삭제했습니다.',
    openTasks: 'Meshy에 남아 있는 작업',
    openTaskShow: '보기',
    openTaskDelete: '삭제',
    checkTitle: '리깅된 GLB 검사',
    checkHint: '로컬에서 검사합니다. 업로드하지 않습니다.',
    checkChoose: '.glb 선택…',
    checkOk: '모든 검사 통과',
    checkFail: '일부 검사 실패',
    checkIds: {
      container: 'GLB 파일', skin: '스킨', joints: '휴머노이드 관절', bindMatrices: '바인드 행렬',
      weights: '정점 가중치', triangles: '삼각형', height: '키', animation: '애니메이션', texture: '텍스처',
    },
    errUnauthorized: 'Meshy가 키를 거부했습니다. 확인하거나 새 키를 만드세요.',
    errCredits: '이 Meshy 계정의 크레딧이 부족합니다.',
    errBusy: '이 Meshy 계정에서 실행 중인 작업이 너무 많습니다. 하나가 끝날 때까지 기다리세요.',
    errFailed: (m) => `Meshy 오류: ${m}`,
  },
};

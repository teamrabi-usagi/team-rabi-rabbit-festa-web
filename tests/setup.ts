import { afterEach } from 'vitest';

// CPUだけのゲームを何百回も回すテストは同期処理でイベントループを長く止める。
// テストのあいだにタイマー1回分だけ返して、vitest のワーカーとの通信（onTaskUpdate）が
// 処理されるようにする（止めたままだと「Timeout calling onTaskUpdate」で exit 1 になる）。
afterEach(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

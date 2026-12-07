# 常用指令。需求：Docker（相容 Docker Desktop 4.12），主機不必安裝 Node。
# 相容性：GNU Make 3.81（macOS 內建）。

.PHONY: help dev preview down check

help:
	@echo "make dev    建置並啟動開發伺服器（http://localhost:5173）與連線用的中繼伺服器（8787 埠）"
	@echo "make preview 打包正式版並啟動（http://localhost:4173），用來試斷網遊玩"
	@echo "make down   停止並移除容器"
	@echo "make check  在容器內跑完整檢查（format、lint、typecheck、test、build）"

# 用 Ctrl+C 結束是正常操作：compose 會回傳 130，不當成錯誤；其他失敗照常回報。
dev:
	@echo "docker compose up --build（按 Ctrl+C 結束）"
	@trap 'exit 0' INT; \
	docker compose up --build; status=$$?; \
	if [ $$status -ne 130 ]; then exit $$status; fi

# 正式版用另一個埠：service worker 依網址分開，才不會讓快取蓋掉 5173 的開發伺服器
# - 直接呼叫 vite，不經過 pnpm：Ctrl+C 時 pnpm 會多印一大段 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL
# - BROWSER=none：容器裡沒有瀏覽器，按 o 不會再報 xdg-open 錯誤（請自己在瀏覽器開網址）
# - Ctrl+C 結束（130）是正常操作，不當成錯誤
# - 容器裡第一個程序（PID 1）收到 Ctrl+C 時，沒有自己處理訊號就會被忽略，所以不能讓 vite 直接當 PID 1：
#   由 sh 當 PID 1 並用 trap 接住 INT／TERM，收到就結束，容器跟著停
preview:
	docker compose build web
	@echo "正式版：http://localhost:4173（請自己在瀏覽器打開；按 Ctrl+C 結束）"
	@trap 'exit 0' INT; \
	docker compose run --rm --no-deps -e BROWSER=none -p 127.0.0.1:4173:4173 web \
		sh -c 'trap "exit 130" INT TERM; pnpm --filter @sti/web build || exit $$?; cd apps/web; ./node_modules/.bin/vite preview --host 0.0.0.0 --port 4173 --strictPort & wait $$!'; \
	status=$$?; \
	if [ $$status -ne 130 ] && [ $$status -ne 0 ]; then exit $$status; fi

down:
	docker compose down

# 先重建映像，讓容器內的原始碼與設定是目前的版本
check:
	docker compose build web
	docker compose run --rm --no-deps web pnpm run check

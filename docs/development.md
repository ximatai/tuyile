# 本地开发与验证

贡献方式见[贡献指南](../.github/CONTRIBUTING.md)，产品与技术边界分别见[产品基线](product-baseline.md)和[架构设计](architecture.md)。本文只保留当前操作方法，版本能力与验证边界见[当前能力](delivery-roadmap.md)。

## 环境与启动

Node版本以[.node-version](../.node-version)为准，pnpm以[package.json](../package.json)为准，依赖以锁文件为准；当前为Node24.15.0、pnpm9.14.2、PostgreSQL18.4。使用对应Node；宿主pnpm包装器选择其他运行时时，使用`corepack pnpm`。

首次准备新工程：

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm env:init
docker compose config --quiet --no-env-resolution
docker compose up -d --wait postgres
corepack pnpm db:migrate
corepack pnpm dev
```

`env:init`创建本地开发、测试、Docker配置，已有文件不覆盖，并仅补齐缺失配置。凭据文件只供当前用户读取，不输出其内容或展开后的Compose配置。`.env.example`仅说明字段，不能作为正式凭据。

| 用途           | Web / API          | 数据库                        |
| -------------- | ------------------ | ----------------------------- |
| 开发           | Vite5178 / API8791 | loopback55439 / tuyile_dev    |
| 自动浏览器测试 | Web5180 / API8793  | loopback55440 / tuyile_test   |
| 编译产物验证   | API8794            | loopback55440 / tuyile_test   |
| Docker验收     | API与静态Web8792   | loopback55441 / tuyile_docker |

使用配置中的`APP_ORIGIN`，不混用localhost与127.0.0.1。所有本地服务只绑定loopback。`api:dev`、`web:dev`、`worker:dev`可分别启动；避免同时运行两份Worker或占用相同端口。Ctrl-C只关闭本次启动的进程，不操作其他实例的后台服务。

开发通常使用Vite。需要编译版时运行`corepack pnpm build`，再分别运行`corepack pnpm start`和`corepack pnpm worker:start`；直接访问API静态站点时，`APP_ORIGIN`必须与该浏览器入口一致。已有静态站点正在服务时，先隔离构建并验证，再更新入口、保留旧hash资源，避免构建清空正在使用的dist。

各实例独立构建和运行，不复制其他实例的.env、数据、dist或node_modules。不得以早期版本为由清空开发库、删除运行卷或改写已应用迁移。

## 账号与密钥

没有默认账号、默认密码或匿名初始化接口。仅首次初始化，通过终端静默输入或密码管理器注入`ADMIN_USERNAME`、`ADMIN_PASSWORD`，运行`corepack pnpm admin:init`；密码12–128字符。已有账号时拒绝重复初始化。不要把密码放入命令历史、共享日志或Git，使用后清除临时环境变量。

管理员在页面新增member或重置他人密码均生成24小时有效的随机临时密码，只展示本次且仅保存哈希；旧密码、旧链接及全部会话失效。临时密码登录后只能改密或退出，必须换成不同的新密码并重新登录后才能访问业务。管理员不能通过管理接口重置自己，正常修改密码仍在账户菜单中。激活与部署侧恢复链接的token位于fragment，页面读取后从地址栏清除，仅保存摘要。

管理员恢复：注入`ADMIN_USERNAME`与新的`ADMIN_RECOVERY_FILE`路径，运行`corepack pnpm admin:recover`。命令只恢复已启用管理员，撤销旧会话/执行授权，将一小时链接写入新建的0600文件，既有文件不覆盖；使用后清理。普通成员通过管理员页面重置。

账户菜单提供修改密码弹窗与退出。普通退出仅撤销当前会话；停用、修改/重置密码撤销全部会话及后续执行授权。会话固定7天，Cookie使用HttpOnly、SameSite=Strict，正式HTTPS同时使用Secure。登录限流为每规范化账号10次/15分钟，公开认证操作每直接连接地址100次/15分钟；测试使用随机账号，不放宽应用限流。

`APP_MASTER_KEY`为32字节十六进制密钥，用于AES-256-GCM加密Provider Key。它与数据库/图片卷分开备份，丢失后无法解密旧配置。`STORAGE_DIR`由API/Worker共享，production要求绝对路径。不同数据库不能共用图片目录，详见[运行与恢复](operations.md)。

### 首次管理员交互示例

例如，在 Bash 中执行以下命令；已有账号的实例不需要再次初始化。输入的密码不会回显，也不会作为命令文本写入历史。

```bash
read -r -p "Administrator username: " ADMIN_USERNAME
read -r -s -p "Administrator password: " ADMIN_PASSWORD
printf '\n'
export ADMIN_USERNAME ADMIN_PASSWORD
corepack pnpm admin:init
unset ADMIN_USERNAME ADMIN_PASSWORD
```

用户名为3—64位小写字母、数字或 `_.-`，首位须为字母或数字；密码12—128字符。也可通过密码管理器安全注入同名环境变量。不要将实际密码直接写入命令或文档。

## 数据库与配置

PostgreSQL初始化分别建立migrator和runtime角色：前者拥有tuyile schema，后者只有schema usage和业务表DML，不能改schema或迁移记录。迁移显式执行并校验checksum；API/Worker只检查schema兼容性和运行身份，发现缺失、不兼容或过度授权即拒绝启动。当前迁移1—42，实际版本以[migrations](../migrations)和启动校验为准。

模型服务通过命名连接管理Base URL和加密Key，从GET /models取得候选，也可手动登记；对话/图片分别发布开放池并指定默认项。目录刷新不自动改动开放范围，能力由管理员声明，已接受任务绑定不可变版本。普通用户只收到允许模型与能力，不收到地址或Key；个人策略按池条目ID与全局开放池取交集。

自动测试使用明确的fake Provider，输出合成图片并经过真实API、Worker、PostgreSQL、解码、文件与额度链路。production禁止fake。新增真实模型调用须有对应授权，不能用fake证明真实服务兼容性。

## 自动验证

### 验证选择

验证按风险选择，不把下面的命令清单当作每次修改都必须执行的流水线。先用最小复现或专项测试确认问题，再验证修复；迭代中只重跑受影响检查，已通过且未受后续改动影响的检查不重复运行。

| 改动范围 | 通常需要 | 何时扩大验证 |
| --- | --- | --- |
| 文档、注释 | 差异检查、链接及内容一致性；公开提交按下文做发布检查 | 文档包含可执行配置或命令时，验证对应命令或配置 |
| 局部样式、画布交互 | 受影响页面的专项浏览器检查；TS/TSX 改动加 typecheck | 影响共享控件、跨页面布局或多种输入方式时，补相关页面和输入场景 |
| 领域规则、公共工具 | typecheck、相关单元测试 | 影响多个调用方时扩大单元及调用链回归 |
| API、数据库、权限、额度、持久化 | typecheck、相关单元和真实 PG 集成测试；涉及用户流程时加专项浏览器检查 | 影响公共鉴权、事务或协议时，跑完整相关集成套件及关键端到端流程 |
| 构建、依赖、CSP、静态资源 | 完整构建及构建产物中的相关检查 | 影响容器打包或运行环境时加 Docker 验证 |
| Worker 生命周期、部署、迁移、备份恢复 | 按变更选择 build、runtime、Docker 或 recovery 演练 | 跨层改动或发布前验证完整受影响链路 |

局部前端修复不因使用了数据库测试环境就必须再跑数据库集成测试，也不因存在 Docker 部署就必须重建镜像。需要更新本地编译版验收环境时可以构建或重建，但无需因此重复执行全部 Docker 测试。新增浏览器检查优先独立、聚焦，避免为验证一个手势改动庞大业务流程。

合入主分支前，根据分支累计改动安排一次回归：运行类型检查、完整构建及受影响套件；纯文档改动除外。跨层功能或影响范围不清时扩大到完整单元、集成及关键浏览器流程。部署候选在目标构建/容器上做冒烟；只有涉及恢复能力的改动或明确安排恢复演练时运行 recovery。相同版本已有有效验证记录可复用，说明对应提交和覆盖范围；后续改动影响结果时才重跑。远程 CI 的检查独立执行，本地不为复制 CI 而机械重复全套。

交付时简述实际运行的检查及结果，并说明有意义但未运行的检查与原因。因环境阻塞而未完成的检查须明确标注，不能写为通过。验证失败先判断是产品缺陷还是测试问题，避免通过无关重试掩盖失败。

### 命令参考

以下是按需选用的命令；仅数据库相关测试需要先启动专用测试数据库：

```sh
docker compose --env-file .env.test -p tuyile-test up -d --wait postgres
corepack pnpm typecheck
corepack pnpm build
corepack pnpm test:unit
corepack pnpm test:integration
corepack pnpm exec playwright install chromium
corepack pnpm test:e2e
corepack pnpm test:runtime
corepack pnpm test:recovery
```

`build`会写入dist，运行前确认不会破坏正在使用的静态站点。验证范围如下：

| 检查        | 重点                                                           |
| ----------- | -------------------------------------------------------------- |
| unit        | 领域规则、能力/规格、预算及依赖边界                            |
| integration | 真实PG事务、权限、并发准入、额度/引用/撤销竞争、迁移与运行角色 |
| e2e         | 账号与隔离、后台创作、画布、Agent、图库/收藏、模型池及账户弹窗 |
| runtime     | 编译API/Worker、私有文件、重启/中断、单Worker及正常关闭        |
| recovery    | 成套备份、新卷恢复、哈希/关系/额度、真实Nginx HTTPS            |

数据库测试必须串行，共用`.codex-temp/database-tests.lock`。reset/seed仅允许loopback55440的`tuyile_test`，不得指向开发或Docker验收库。强制中断留下锁时先确认没有存活测试进程，再处理锁；不能靠删锁绕过并发守卫。

演示文稿专项集成命令为 `corepack pnpm test:integration -- tests/integration/presentations.test.ts tests/integration/agent.test.ts`。浏览器专项用 `corepack pnpm test:e2e -- tests/e2e/presentations.spec.ts`。编译版用 `corepack pnpm test:e2e -- --config playwright.built.config.ts tests/e2e/presentations.spec.ts`，先构建再运行。浏览器用例使用假模型和合成截图，检查落地 PPTX 的原生图文对象；PowerPoint 客户端打开与编辑单独验收。

专项浏览器测试通过统一入口运行，例如 `corepack pnpm test:e2e -- tests/e2e/text-canvas.spec.ts --grep "text palette"`，同样执行专用数据库准备与串行锁保护。不能绕过该入口直接并发运行会改写测试库的 Playwright。文案测试分为侧栏、配色/操作条边界、直接创作、Agent 四个独立项目场景；触控板模拟单独运行 `corepack pnpm test:e2e -- tests/e2e/canvas-gestures.spec.ts`。

图片修改专项为 `corepack pnpm test:e2e -- tests/e2e/image-edit.spec.ts`。编译版弹窗、标注和CSP检查先完成build，再运行 `corepack pnpm test:e2e -- --config playwright.built.config.ts`（同时覆盖 SVG 生成、下载及参考转换）；入口使用loopback8794及同一专用测试库，仍须串行，不是生产部署或真实模型验收。

触控板人工验收在本地合成数据环境执行：准备一张图片、短便签和可滚动的长便签，分别在图片、便签标题、正文和编辑框上捏合，确认只缩放画布、浏览器页面比例不变；普通双指滚动在长正文和编辑框内只滚动文字（到边界也不带动页面），短正文与图片上的行为一致。缩放后检查可编辑、保存和刷新恢复。记录浏览器、系统及实际触控板结果；Ctrl+wheel 自动化只能模拟 Chromium 捏合事件，不能标记为真实硬件验收通过。

e2e自行启动/关闭测试服务，凭据随机，截图和trace被忽略。非认证场景通过共享登录辅助函数复用有效管理员Cookie，每次用auth/me验证会话，失效后重新走真实登录；测试库准备时删除旧Cookie缓存，缓存只写入权限0600的忽略文件。初始密码、普通用户登录、退出和撤销仍走真实认证流程；不能放宽应用限流来适配反复登录的测试。界面验收以1440/1920桌面为主。浏览器几何检查应等真实布局动画结束，不以固定sleep或过渡中的跨帧测量冒充稳定布局。

恢复演练需要Docker Desktop、OpenSSL及Chromium。自建隔离的 Compose 测试项目可用 `TUYILE_RECOVERY_SOURCE_PROJECT` 指定符合 `tuyile-…-test` 命名的来源。演练会暂时停止再恢复原专用测试PG，只清理本次随机新卷，不改开发库。详细失败与中断清理见[运行手册](operations.md)。

## Docker与生产浏览器验证

```sh
docker compose --env-file .env.docker -p tuyile-docker config --quiet --no-env-resolution
docker compose --env-file .env.docker -p tuyile-docker --profile app up -d --build --wait
corepack pnpm test:docker
docker compose --env-file .env.docker -p tuyile-docker --profile app stop api worker
```

Docker使用独立库、图片卷和合成账号；验收脚本不清空已有数据，不使用开发库。容器以非root运行，API/Worker不接收迁移密码；本地Compose为development HTTP，production要求HTTPS Origin。停止或down保留卷，不使用`-v`。

标准控件由Ant Design提供，动态样式传递页面nonce，CSP不放开任意内联脚本。[补丁说明](../patches/README.md)记录底层滚动条/弹窗样式nonce修正；改动相关组件时要验证构建版CSP、滚动锁、关闭动画及焦点，而不只验证Vite。

CI复用这些合成验证，不执行公开部署。远程CI是否通过以其实际记录为准；本地通过不等于远程已运行。日志、截图、备份、凭据和生成素材留在忽略目录或运行卷，不进入Git。

## 公开提交与发布

提交前运行`corepack pnpm check:release`检查Git暂存区，再按[发布指南](releasing.md)扫描历史与源码包。`private: true`防止工作区包误发布到npm；项目许可见[LICENSE](../LICENSE)，第三方依赖保留各自条款。

## 额度与升级兼容

每日图片额度默认用户100张、管理员不限额；API/数据库以imageLimit=-1表示不限，usage.available=null，界面只展示“不限额”。用户管理可显式改为有限额度，角色仅决定初始默认值，不跳过其他保护。默认上游生图尝试上限300次/日；存储、并发、队列、单次张数及模型能力仍独立执行。升级器在执行尚未应用的0015迁移时，于同一事务锁定并保留全部已有额度，只更新新账号默认值，不根据20张或60次推断管理员意图。已应用0015且没有原始备份的数据库无法自动辨认历史手动值，不做猜测性回退；如需补正，须按原始配置核对后显式修改。

## 用户与创作预设维护

用户搜索由服务端按完整用户名范围执行，并按搜索条件独立分页。用户配置草稿接入会话导航保护：关闭抽屉、路由跳转及返回需要确认，刷新或关闭标签页触发浏览器离开提示；保存期间阻止路由离开。

公共提示词维护入口为提示池右上角“管理创作预设”，仅管理员可访问。迁移 0016 导入原有三条模板，0017 扩充管理审计动作；升级后不再通过源码数组追加，也不在启动时重新种植或覆盖内容。新增默认为未上架，编辑后保存生效。前台重新进入即可取得更新，已打开页面最多约 15 秒更新；管理员保存也会失效本会话的提示池缓存。测试 reset 只在专用 tuyile_test 恢复初始模板，不作用于开发或部署库。

迁移 0018 追加 33 条原创中文示例，连同原有 3 条共 36 条，覆盖商品、宣传、摄影、插画、空间、视觉设计、界面、人物、创意合成和图解。初始内容默认上架，管理员可按实际用途修改或下架。迁移仅插入不存在的稳定 ID，不覆盖同 ID 的现有正文或上下架状态；不会在每次启动时恢复模板。提示词含可直接使用的具体示例，用户可带入创作区后调整主体和要求；模板质量尚未通过付费模型逐条生成验证。

迁移0022为新收藏记录公共提示词来源并约束同一工作区的来源唯一；不推断或改写历史私人收藏。公共收藏由服务端读取已上架正文，重复请求返回已有副本；管理员更新和下架不改变私人副本。

0023增加服务端创作草稿及参考图引用，不推断浏览器中尚未提交的内存内容。专项验证覆盖防抖、串行、丢响应、版本冲突、真实PG归属和资产删除竞争，以及浏览器刷新、登录、多标签页和断网重试。

## 保存失败与来源配置

开发前端5178与API静态入口8791是不同来源；运行实例只接受APP_ORIGIN指定的来源。API启动日志展示生效的origin，修改本地配置后须重启API；已有进程可能仍保留先前静态入口的来源配置。遇到“访问来源不匹配”时先核对浏览器入口与该日志，不放宽Origin校验或改写代理Origin。画布未保存内容保留在当前页，API配置生效后使用“重试保存”；不要为此刷新或重新加载画布。

## 发布新用户示例

升级时执行新增迁移0024、0025，无需重置现有数据。在用户管理中打开“新用户示例”，选择管理员自己的已验收项目：画布仅含三张成功生成图片，来源关系必须为两张独立文生图和一张同时引用前两张的合成图。确认后发布私有快照；图片不进入源码或公开静态目录。后续编辑源项目不改变已发布版本，重新发布仅影响之后新增的 member。账号初始化失败时，用户项目页或管理员账号抽屉可重试；没有有效模板时新增用户保持普通空项目体验，不追溯补发。

来源项目选择器支持跨全部本人项目的服务端搜索与分页。源码与镜像不附带已发布模板或真实生成图片，部署者需自行准备有权分发的示例；准备图片的真实模型调用由自己的服务账号计费，向新用户复制已发布示例不调用模型。

专项浏览器用合成 Provider 验证管理员发布、页面新增用户、临时密码激活、再次登录自动进入副本、示例提示词和来源、五个普通菜单、管理页面/API拒绝和跨用户资产隔离。Docker 使用独立合成模板并在验收后仅停用本次模板；不调用付费模型或复制本机真实示例数据。

## CI 分层与完整验收

普通前端 PR 运行类型检查、构建、全部单元/真实PG集成、运行时检查及 `corepack pnpm test:e2e:smoke`。关键套件包含真实生图/私有图片、Agent确认、用户激活/权限、画布手势与文案引用/版本冲突；不会复用依赖管理场景留下的配置。后端、共享包、持久化、迁移、依赖、测试、脚本、工作流等变更以及未知路径采用完整端到端回归。纯文档 PR 保留发布/安全、类型、构建和单元检查，跳过服务及数据库测试。具体分类以 `scripts/ci-scope.mjs` 为准，新增路径默认保守。

PR 中根 `package.json` 经 Git 对比确认只变更稳定版本号时，按其余文件确定验证范围。仅改版本号或同时改普通前端时仍执行前端冒烟。依赖、脚本、工作区清单或锁文件的改动保留原有验证范围。主分支和手动发布验收继续按下文执行。

工作流只在 PR 和主分支 push 触发，PR 新提交取消旧运行；固定的 foundation 检查始终存在，避免按路径跳过整个工作流导致门禁悬挂。CI 连续累计3项失败即停止，成功运行不减少该层已选套件覆盖；普通浏览器操作10秒超时、导航30秒，明确指定的长任务等待保持原限制。

主分支执行完整端到端及容器冒烟。`test:docker` 仍包含真实API/Worker、配额、私有文件和双账号隔离，浏览器只验证构建版登录、图片预览、CSP/nonce、弹窗滚动锁/焦点与确认框。此前的广泛构建版业务回归保留为 `corepack pnpm test:docker:full`。UI共享组件、补丁、部署、构建配置等高风险变更在PR执行扩展容器验收；发布前通过 GitHub Actions 的 Verify → Run workflow 手动执行全量（含扩展容器回归）。此次分层接受少量普通界面边角回归到主分支全量时才发现的风险，不自动部署。

迁移0028补齐token记录字段，不重置额度或任务。升级前历史生图未保存用量，无法从图片或提示词准确反推；历史规划只保留已记录token，不补造缓存和费用。用量/费用回归使用合成响应与Provider，不调用付费模型。

连续创作专项使用独立编译版入口：先 build，再运行 `corepack pnpm test:e2e -- --config playwright.upgrade.config.ts`，覆盖探索、圈注、比较、Agent 保持要求/衍生、SVG 下载和跨项目复用。该 fixture 接管模型目录，只在独立重建的 tuyile_test 中运行；默认完整 e2e 仍保留旧配置接入测试的初始状态，不依赖专项测试先运行。导出的合成 SVG 留在忽略目录，可交外部矢量工具检查结构、颜色和编辑互通。

候选镜像离线运行 `node dist/svg/check.js`（Docker 使用 `--network none`），在目标架构验证最大 SVG、真正终止后恢复、队列边界和 Linux 原生分配/CPU 硬限。Docker 冒烟通过应用接口验证 SVG 私有预览、下载和栅格副本，并用同一入口的 `--linux-limits-only` 模式验证 Linux 硬限。独立检查不加载应用配置、不连接数据库或调用模型。不能从 macOS/arm64 的通过外推 Linux/amd64。

外部 Agent 专项可运行 `corepack pnpm test:e2e -- tests/e2e/external-agent.spec.ts`，通过实际 MCP HTTP 入口及合成 Provider 验证项目授权、画布同步、版本冲突、任务结果、显式放置、项目活动记录和撤销。

# API 契约来源说明

2026-12-02 用户充值记录：新增 `GET /admin/v1/users/{id}/recharge-orders`，权限 `user:manage`，支持 `pageNum/pageSize/status`（每页最多50条）；返回统一分页充值订单及同订单历史 `balanceAfterCents`，金额单位为分，缺失余额为null。按路径用户ID限定范围，存在但无充值返回空页，不存在用户404，已注销账号保留的财务记录可查；响应no-store。用户列表增加只读抽屉，不触发查单、支付或资金更新，无数据库迁移。完整契约见后端 `docs/API-CONTRACT.md`。

2026-12-01 账号注销管理：`GET /admin/v1/users` 新增可选 `cancelState=recoverable|expired`（大小写不敏感，空值不筛，其它值 400；用 `EXISTS` 子查询保证分页 total 准确），把 `accountStatus=4` 拆成「还能救」与「已过期待清理」；`accountStatus` 缺省时后端默认排除 `account_status=3` 墓碑账号，只有显式传 `3` 才返回。列表/详情共用 `UserItem` 新增 `cancelReasonCode`（1 不再使用 / 2 隐私 / 3 体验 / 4 其他）与 `cancelVerifyChannel`（1 短信 / 2 邮箱 / 3 微信），取自活跃凭据；新增 `cancelExecutedAt` 仅详情接口、已注销账号有值，列表恒为 null。新增只读 `GET /admin/v1/users/{id}/cancellation`，返回 `current` + `history` + `logs`（各取最近 20 条倒序，时间戳为 epoch ms），`logs[].operatorType` 为 `USER/ADMIN/SYSTEM` 字符串、`actionType` 含 `SYSTEM_ABORT`。`POST /users/{id}/cancellation/recover` 的 `remark` 收紧为必填 8–200 字（trim 后计数）。管理端只读 + 唯一可逆动作，不新增强制注销/立即清理/删号入口，权限仍为 `user:manage` 与 `user:cancel:recover`，无数据库迁移。

2026-12-01 健康档案只读字段补全：`GET /admin/v1/users` 与 `/{id}` 的 `age` 改为服务端按 `user_health.birth_date` 派生（无生日回退库中 `age`，两者皆无返回 `null`）；`GET /admin/v1/users/{id}/archive` 的 `profile` 新增 `birthDate`/`birthPrecision`/`bloodType`/`bloodTypeText`/`residence`/`occupation`，`owner` 新增 `gender`（0 未填写 / 1 男 / 2 女）/`genderText`（服务端派生），口径与 `GET /api/v1/users/me` 一致。管理端仅只读展示，不新增写接口与权限点，权限仍为 `user:manage` 与 `health:archive:view`。前端对 `age=null` 显示 `—`，不再用 `0` 兜底。注销原因文案（`cancelReasonLabel`）与小程序 `CANCEL_REASONS` 统一为「不再使用 / 隐私顾虑 / 功能不满意 / 其他」。

2026-10-27 反馈审批：状态仅0待审批/2已完成；列表按实际官方回复是否为空筛选和映射，兼容历史处理中/关闭记录。PUT /admin/v1/feedbacks/{id}/reply 提交非空officialReply并固定携带replyStatus=2，兼容旧后端必填校验；服务端成功回复自动写2，页面不再手选状态。待办与列表使用同一规则，无数据库迁移。详见后端权威契约“用户反馈闭环”。

权威仓库：https://github.com/xiaoyejinjier/GlucoPilot-backend
权威文件：docs/API-CONTRACT.md
调用方发布前应在验收记录中登记对应后端提交 SHA 和镜像标签。
用户端 /api/v1/**，管理端 /admin/v1/**；响应 { code, message, data, requestId }，成功码 0。

2026-10-27食品换图：管理员已保存的/api/v1/foods/images/{mediaId}登记配图优先于识别来源实拍，列表及编辑重开保持同一选择，用户端foods.imageUrl同样优先返回登记配图。默认卡通兜底不覆盖实拍；reviewImage/source_media_id保留，原图文件不改动，复用原接口及字段，无迁移。

2026-10-26：GET /admin/v1/work-reminders增加FOOD_REVIEW“待审核食品”，需要food:library:manage，只统计未删除、AI_ESTIMATE且下架食品；GET /admin/v1/foods增加pendingReview=true数据库分页筛选，与汇总条件一致。点击进入/nutrition/foods?review=pending&reminder=刷新标识，清空旧条件；保存/启用/删除成功即刷新信封，审核后移出待办。无数据库迁移。

2026-10-21：社区联调对齐——`GET /api/v1/news/{id}` 详情增加 `tags`；管理端文章/举报接口已落地（非 UI 占位），联调以 backend `docs/API-CONTRACT.md` 与对应提交 SHA 为准。举报列表字段为 JDBC snake_case（`target_type`/`created_at` 等）。

2026-10-21：内容媒体增加 `news-video`（MP4≤100MB）与公开读 `/api/v1/cms/videos/{id}`；开发态 MinIO 上传走同源代理 `/api/v1/media-files/minio-uploads/{token}`；部署默认 MinIO；资讯正文 `contentBody` 为 HTML（管理端 wangEditor），小程序详情 `rich-text` 渲染。purpose：`news` / `banner`（JPG/PNG≤5MB）、`news-video`。

2026-10-20 V35：文章详情增加videos:[{mediaId}]，GET /admin/v1/community/articles/{id}/videos/{mediaId}要求content:news:list且验证文章关联，成功为no-store鉴权video/mp4二进制，失败仍ApiResponse。Blob仅供当前账号/文章临时播放，管理员核验视频后终审，AI初审不覆盖媒体。完整契约见“回复、投稿媒体与用户主页”。

2026-10-20后续：GET /admin/v1/exports支持status/keyword/pageNum/pageSize，POST /exports/{id}/generate真实生成/重试，GET /exports/{id}/file返回鉴权XLSX二进制，均需export:task:manage，无Mock回退；完成文件为固定数据快照，失败仍ApiResponse。user:manage的GET /users及新增GET /users/{id}返回实际phone并保留phoneMasked，未绑定为空，健康档案/公开资料脱敏不变。V34迁移、日期上限及记录范围见权威契约。

2026-10-20：文章详情增加images:[{mediaId}]；GET /admin/v1/community/articles/{id}/images/{mediaId}需content:news:list，成功返回image/*二进制且no-store，错误仍ApiResponse。Blob仅供当前文章预览，不能读取未关联图片；管理员一并终审配图，现有AI初审仅检查文字。V33已在核对的本机开发库备份迁移。

2026-10-20布局补充：文章筛选语义不变，默认全部状态/来源，增加重置。评论回复契约见后端“评论回复与显示”，V32已在核对后的本机开发库应用并保留旧评论；不新增管理端私信或用户隐私读取范围。

2026-10-20后续：C端投稿/分类/举报及自定义标签接口、AI初审队列已实现，14篇六类科普已入本机开发库等待审核；不再是仅UI占位。管理端举报为独立菜单，轮播图管理入口移除。初审通过只进入管理员终审，版本及权限约束不变；真实AI调用和终审公开尚待重启后验收。

2026-10-20补充：文章管理默认查询所有官方资讯与社区投稿，GET /admin/v1/community/articles支持status/source/keyword/pageNum/pageSize，source为OFFICIAL或COMMUNITY，发布人来自author公开昵称与社区号。列表、详情、审核和举报管理端控制器已实现并通过权限及数据库测试；需要重启本次后端以注册新路由。用户投稿接口、AI任务及示例文章导入仍是后续阶段，不能以管理端接口完成代替全链路验收。

2026-10-20：社区文章审核与举报管理UI按权威契约“社区投稿、分类与审核”实现。GET /admin/v1/community/articles、/articles/{id}、/reports读取队列/详情；POST /articles/{id}/review、/retry-ai、/reports/{id}/resolve提交版本化审核或举报处理（后端已启用，见 2026-10-21 联调说明）。

2026-10-20：食品DTO新增只读reviewImage，待审核列表及编辑预览优先用户实拍。通过GET /admin/v1/foods/{id}/review-image携带运营Bearer读取图片二进制，缺失时回落原配图；reviewImage与Blob临时地址不得写入食品公开image字段。依赖后端V30来源照片关联迁移，详见权威契约“管理端食物图片”。

内容媒体：`/admin/v1/cms-media*` + 公开读 `/api/v1/cms/images/{id}`、`/api/v1/cms/videos/{id}`（默认 MinIO；local 联调亦可）。

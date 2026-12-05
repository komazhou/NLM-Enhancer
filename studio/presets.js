/**
 * Mermaid Studio 图表预设模版库
 */

window.MERMAID_STUDIO_PRESETS = {
  visio_flowchart: `---
config:
  themeVariables:
    fontFamily: "SimSun, 'Times New Roman', serif"
    dropShadow: none
  flowchart:
    defaultRenderer: elk
    curve: stepBefore
    htmlLabels: true
---
flowchart TB
    A["用户提交结算请求"] --> B{"库存与风控校验：<br>库存充沛 + 账户正常？"}
    B -- 否 --> C["提示校验未通过并返回购物车"]
    B -- 是 --> D["锁定库存并生成预支付订单"]
    D --> E["调用第三方支付网关接口"]
    E --> F{"支付结果异步回调判定"}
    F -- 超时/失败 --> G["释放锁定库存并更新订单状态为已关闭"]
    F -- 成功 --> H["扣减库存并触发物流发货通知"]`,

  formula_experiment: `---
config:
  themeVariables:
    fontFamily: "SimSun, 'Times New Roman', serif"
    dropShadow: none
  flowchart:
    defaultRenderer: elk
    curve: stepBefore
    htmlLabels: true
---
flowchart TB
    A["步骤 S1: 双通道同步采集<br>振动信号 s<sub>vib</sub>(t) 与环境声压信号 s<sub>mic</sub>(t)"] --> B["滑动时间窗 T<sub>win</sub> 内计算离散互相关函数 R<sub>vm</sub>(t)"]
    B --> C["在 0 到 t<sub>max</sub> 内搜索极大值点，提取动态群时延 τ"]
    C --> D["对对齐信号执行短时傅里叶变换 STFT<br>解算时频互谱密度矩阵 P<sub>vm</sub>(t,f)"]
    D --> E["计算各时频单元相干系数 γ<sub>vm</sub><sup>2</sup>(t,f)"]
    E --> F{"起振激活判据检验：<br>E<sub>vib</sub>(t) ≥ E<sub>th</sub> ?"}
    F -- 是 --> G["计算动态门限系数：<br>α(t) = 0.45 + 0.2 · exp(-E<sub>vib</sub>/E<sub>norm</sub>)"]
    F -- 否 --> H["掩模置零 M(t,f) = 0"]
    G --> I{"相干谱阈值判定：<br>γ<sub>vm</sub><sup>2</sup>(t,f) ≥ α(t) ?"}
    I -- 是 --> J["矩阵点乘滤波生成纯化声谱：<br>S<sub>pure</sub>(t,f) = M(t,f) · S<sub>mic</sub>(t,f)"]
    I -- 否 --> H
    H --> J
    J --> K["输出客观音色表征参数向量 η<sub>k</sub> 与纯化声谱"]`,

  architecture: `flowchart TD
    subgraph 客户端接入层
        C1["Web 端应用"]
        C2["移动端客户端"]
    end

    subgraph API 网关集群
        GW["统一 API 网关"]
    end

    subgraph 核心微服务集群
        S1["用户与鉴权服务"]
        S2["订单与交易服务"]
    end

    subgraph 持久化存储层
        DB1[("MySQL 主从数据库")]
        Cache[("Redis 缓存集群")]
    end

    C1 --> GW
    C2 --> GW
    GW --> S1
    GW --> S2
    S1 --> Cache
    S2 --> DB1`,

  sequence: `sequenceDiagram
    autonumber
    actor 用户 as 终端用户
    participant Client as 前端应用客户端
    participant Auth as 统一认证中心
    participant API as 业务资源服务器

    用户->>Client: 访问受保护资源
    Client->>Auth: 携带凭据申请授权 Token
    Auth-->>Client: 校验通过下发 Access Token
    Client->>API: 携带 Token 请求业务数据
    API-->>Client: 验证令牌有效并返回数据响应
    Client-->>用户: 渲染呈现受保护业务界面`,

  state: `stateDiagram-v2
    [*] --> 待审核
    待审核 --> 审核通过: 校验合规
    待审核 --> 驳回修改: 发现缺陷
    驳回修改 --> 待审核: 重新提交
    审核通过 --> 发布运行: 上线部署
    发布运行 --> 已归档: 任务生命周期结束
    已归档 --> [*]`,

  mindmap: `mindmap
  root((NLM-Enhancer))
    核心增强
      Mermaid Studio 独立画板
      全选与批量删除来源
      对话一键沉淀为来源
    高质交互
      输入框 @ 引用数据源
      提问顶部吸顶钉住
      时间轴快速跳转
    知识沉淀
      单轮回答复制与标记
      全场对话流式导出
      公式渲染与复制`,

  class: `classDiagram
    class DiagramRenderer {
      +String code
      +String theme
      +render()
      +exportPng()
      +exportSvg()
    }
    class StudioCanvas {
      +Float scale
      +Float translateX
      +Float translateY
      +pan()
      +zoom()
      +reset()
    }
    DiagramRenderer --> StudioCanvas : 挂载至`,

  gantt: `gantt
    title 项目功能迭代排期
    dateFormat  YYYY-MM-DD
    section 核心解耦
    Mermaid Studio 独立画板   :done,    des1, 2026-09-01, 2026-09-10
    双轨制剪藏支持           :active,  des2, 2026-09-11, 2026-09-25
    section 性能攻坚
    启动冷冻与高频RAF消除    :done,    des3, 2026-09-18, 2026-09-27`,

  er: `erDiagram
    NOTEBOOK ||--o{ SOURCE : contains
    NOTEBOOK ||--o{ CHAT_TURN : records
    SOURCE {
      string id PK
      string title
      string type
    }
    CHAT_TURN {
      string turn_id PK
      string question
      string answer_markdown
    }`,

  blank: `flowchart TD
    A["模块 A"] --> B["模块 B"]`
};

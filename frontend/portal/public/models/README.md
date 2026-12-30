# 3D 工作室

门户的 `/3d` 页面加载 `studio.glb`。房间、家具、配件、猫和灯分别使用 Cycles 烘焙的光照贴图，贴图均内嵌在 GLB 中。旋转和缩放只改变相机，双显示器始终使用门户数据绘制。Cycles 烘焙时关闭直射阳光。网页通过一次深度渲染记录百叶窗和枝叶的遮挡，再根据时段和天气调节日照、台灯和环境色。

## 检查场景

在 Blender 5.3.1 中打开仓库内的 `artwork/studio/Yunzai.blend`。按 F12 查看原始场景渲染。素材已打包。物体的 `studio` 自定义属性标识导出分组，新增网格或曲线时也需要设置。保持原交互物体的分组名，移动后在 `src/scene3d/types.ts` 核对热点位置。

`artwork/studio/preview.png`、`turn-3.png` 和 `orbit.png` 是上一版模型的视角参考。当前网页还会在加载后生成猫毛、地毯绒毛、阳光和天气效果，请在 `/3d` 验收最终画面。

## 天气与材质

- `StudioWeather.ts` 管理雨雪渐变、玻璃水珠折射和两批实例化粒子。`landscape.ts` 为雨雪绘制共享地形。移动或缩放窗户后需校对玻璃坐标、粒子范围和 `studioLight.ts` 的透光范围。
- `fibers.ts` 从 `zone_cat` 和 `Shag_Rug` 表面采样位置与贴图坐标。移动猫后需同步修改地毯压绒区域。
- 小狗在 Blender 的 `Snowy puppy` 集合中，近景见 `artwork/studio/puppy.png` 和 `puppy-side.png`。标记为 `preview_coat` 的毛发只供 Cycles 渲染。网页在身体、头部和尾巴上生成轻量绒毛，单独保留眼睛和鼻子等面部细节。
- 导出时保留 `zone_dog`、`zone_dog_head`、`zone_dog_face` 和 `zone_dog_tail` 四个分组。移动小狗后请同步更新场景属性 `dog_origin`、`dog_head` 和 `dog_tail` 中的世界坐标，以及网页提示位置。点击头部或身体应触发歪头和摇尾巴。
- 点击窗户，依次检查晴天、细雨、飘雪和夜景，旋转确认雨雪被窗框和室内物品遮挡。开启系统减少动态效果时，雨雪应静止。

## 重新烘焙与导出

在仓库根目录运行以下 PowerShell 命令。脚本优先使用可用的 GPU，完成 UV 展开和光照烘焙后写入指定 GLB，不保存对源工程的修改。

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --disable-autoexec "artwork/studio/Yunzai.blend" --python-exit-code 1 --python "artwork/studio/export.py" -- "frontend/portal/public/models/studio.glb"
```

更新模型后同步修改 `StudioEngine.ts` 中的模型版本参数，避免浏览器复用旧缓存。构建后在浏览器中依次检查初始画面、小幅旋转、侧视和返回全景。

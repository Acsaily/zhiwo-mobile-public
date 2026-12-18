# 知我手机版 · 0.1.4-offline

纯离线 Android 工单本，零联网权限。记录只保存在本机。首次打开是空白账本，可以直接在「工单」里点加号，之后再归入主线。

- **工单** 支持改期、移动、撤销、周期打卡和计数。语音输入使用设备端中文识别，需要麦克风授权和本地语言包，不支持时可以打字。
- **主线** 可以整理方向、折叠分组、移动主线和处理临时杂项。
- **日历** 可以查看月、周安排并改期。**统计** 可以按价值度查看产出。
- 点右上角备份按钮，用系统文件选择器保存 JSON。导入会按记录编号合并，保留删除标记。演练只使用独立样例。卸载或清除数据前请先导出，妥善保管明文文件。

在 Releases 下载签名 APK。应用标识为 `com.personal.zhiwo.mobile.offline`。

## 本地构建

使用 Node.js 22.13+、JDK 21、Android SDK 36 和 Gradle 8.14.3。

```sh
npm ci
npm test
npm run android:sync
gradle -p android :app:assembleRelease
```

发布构建默认未签名。使用自己的密钥通过 Android SDK 的 zipalign 和 apksigner 对齐、签名并验证。

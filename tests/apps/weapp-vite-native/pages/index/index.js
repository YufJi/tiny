const require_dist = require("../../dist.js");
// src/pages/index/index.ts
Page({
	data: { hello: {
		title: "Hello weapp-vite",
		description: "这是最基础的 weapp-vite 模板，包含快速开发所需的构建与热更新能力。",
		docs: "https://vite.weapp.dev",
		links: [{
			text: "复制文档链接",
			url: "https://vite.weapp.dev"
		}, {
			text: "GitHub 仓库",
			url: "https://github.com/weapp-vite/weapp-vite",
			variant: "ghost"
		}]
	} },
	onClick() {
		console.log("on click");
	},
	async goToLayouts() {
		await require_dist.wpi.navigateTo({ url: "/pages/layouts/index" });
	}
});

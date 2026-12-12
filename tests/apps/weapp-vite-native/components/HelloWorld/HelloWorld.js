const require_dist = require("../../dist.js");
// src/components/HelloWorld/HelloWorld.ts
Component({
	properties: {
		title: {
			type: String,
			value: "Hello weapp-vite"
		},
		description: {
			type: String,
			value: "欢迎使用 weapp-vite 模板。"
		},
		docs: {
			type: String,
			value: ""
		},
		links: {
			type: Array,
			value: []
		}
	},
	lifetimes: { attached() {
		if (!this.data.links?.length && this.data.docs) this.setData({ links: [{
			text: "复制文档链接",
			url: this.data.docs
		}] });
	} },
	methods: { async copyLink(event) {
		const url = event.currentTarget.dataset?.url;
		if (!url) return;
		try {
			await require_dist.wpi.setClipboardData({ data: url });
			await require_dist.wpi.showToast({
				title: "链接已复制",
				icon: "success",
				duration: 1500
			});
		} catch (error) {
			console.error("复制链接失败", error);
		}
	} }
});

import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');

if (!target) throw new Error('アプリケーションの描画領域がありません');

mount(App, { target });
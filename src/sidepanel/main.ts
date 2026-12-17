import { mount } from 'svelte';
import './sidepanel.css';
import SidePanel from './SidePanel.svelte';

mount(SidePanel, { target: document.getElementById('app')! });

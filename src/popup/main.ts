import { mount } from 'svelte';
import './popup.css';
import Popup from './Popup.svelte';

mount(Popup, { target: document.getElementById('app')! });

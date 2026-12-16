// Floating reference window entry.
import { mount } from 'svelte';
import '../styles/tokens.css';
import '../styles/base.css';
import ReferenceWindow from './ReferenceWindow.svelte';

mount(ReferenceWindow, { target: document.getElementById('app')! });

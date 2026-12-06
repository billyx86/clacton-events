import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { resolveAuthorName } from '../utils/authorName';
import '../styles/Header.css';

const Header = () => {
    const [isNavVisible, setIsNavVisible] = useState(false);
    const [user, setUser] = useState(null);
    const [loggedInName, setLoggedInName] = useState('');
    const [showDropdown, setShowDropdown] = useState(false);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (user) => {
            if (user) {
                setUser(user);
                getUserName(user);
            } else {
                setUser(null);
                setLoggedInName('');
            }
        });

        const getUserName = async (user) => {
            // A permission/network error must not reject silently inside the
            // onAuthStateChanged callback — treat it like a missing document
            // and resolve through resolveAuthorName. (issue #34)
            let docData = null;
            if (user.email) {
                try {
                    const userRef = doc(db, 'users', user.email);
                    const userSnap = await getDoc(userRef);
                    if (userSnap.exists()) {
                        docData = userSnap.data();
                    }
                } catch (error) {
                    console.error('Failed to read user profile document:', error);
                }
            }

            const resolvedName = resolveAuthorName(docData, user);
            const hasDocName = Boolean(
                docData && typeof docData.name === 'string' && docData.name.trim()
            );
            // Business accounts show the full name; personal accounts with a
            // profile name show the first word. Missing/failed docs resolve
            // via resolveAuthorName so loggedInName is always non-empty.
            if (hasDocName && docData.accountType !== 'business') {
                setLoggedInName(resolvedName.split(/\s+/)[0]);
            } else {
                setLoggedInName(resolvedName);
            }
        };

        return () => {
            unsubscribe();
        };
    }, []);

    const handleSignOut = () => {
        signOut(auth).then(() => {
            setUser(null);
            setLoggedInName('');
        }).catch((error) => {
            console.error('Failed to sign out:', error);
        });
    };

    const toggleNav = () => {
        setIsNavVisible(!isNavVisible);
    };

    const toggleDropdown = () => {
        setShowDropdown(!showDropdown);
    };

    return (
        <div className="header">
            <div className="header-container">
                <button
                    type="button"
                    className="menu-icon"
                    aria-expanded={isNavVisible}
                    aria-controls="header-nav"
                    aria-label="Toggle navigation"
                    onClick={toggleNav}
                >
                    <span>☰</span>
                </button>
                <div className="logo">
                    <p><Link to="/">Clacton Events</Link></p>
                </div>
                <nav id="header-nav" className={`nav ${isNavVisible ? 'show' : ''}`}>
                    <ul>
                        <li><Link to="/">Home</Link></li>
                        <li><Link to="/events">Events</Link></li>
                        <li><Link to="/about">About</Link></li>
                    </ul>
                </nav>
                <div className="auth-buttons">
                    {user ? (
                        <div className="user-menu">
                            <button onClick={toggleDropdown} className="user-menu-button">
                                {loggedInName ? `${loggedInName}` : 'User'}
                            </button>
                                <div className={`dropdown ${showDropdown ? 'show' : ''}`}>
                                    <Link to="/profile">Profile</Link>
                                    {/*<a href="/account-settings">Account Settings</a>*/}
                                    <button type="button" onClick={handleSignOut}>Log Out</button>
                                </div>
                        </div>
                    ) : (
                        <>
                            <Link className="login-signup-buttons" to="/login">Log in</Link>
                            <Link className="login-signup-buttons" to="/signup">Sign Up</Link>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default Header;
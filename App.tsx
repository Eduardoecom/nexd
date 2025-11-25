
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Screen, Ride, RideRequest, RideEstimate, ChatMessage, DriverProfile, PassengerProfile, User, GlobalConfig } from './types';
import { database } from './services/Database';

// Screens
import HomeScreen from './components/screens/HomeScreen';
import DriverScreen from './components/screens/DriverScreen';
import PassengerScreen from './components/screens/PassengerScreen';
import LoginScreen from './components/screens/LoginScreen';
import RegisterScreen from './components/screens/RegisterScreen';
import AdminScreen from './components/screens/AdminScreen';
import ServerScreen from './components/screens/ServerScreen';

// Modals
import Notification from './components/Notification';
import LocationModal from './components/modals/LocationModal';
import ChatModal from './components/modals/ChatModal';
import DriverConfigModal from './components/modals/DriverConfigModal';
import PassengerNameModal from './components/modals/PassengerNameModal';
import AdminPasswordModal from './components/modals/AdminPasswordModal';

import { ADMIN_PASSWORD, ARRIVED_SOUND, FINISHED_SOUND } from './constants';

// Helper to convert API waypoints to map format
const formatWaypoints = (waypoints: { lat: number, lon: number }[]): [number, number][] => {
    if (!waypoints || waypoints.length === 0) return [];
    return waypoints.map(wp => [wp.lat, wp.lon]);
};

// Helper to get public IP (kept for backend data but removed from UI)
const getPublicIP = async (): Promise<string | null> => {
    try {
        const response = await fetch('https://api.ipify.org?format=json');
        if (!response.ok) throw new Error('Failed to fetch IP');
        const data = await response.json();
        return data.ip;
    } catch (error) {
        // Silently fail for IP to not block app usage
        console.warn("Could not get public IP address (likely adblocker):", error);
        return '127.0.0.1'; // Fallback
    }
};

const generateVipCode = (name: string): string => {
    const prefix = (name || 'USER').substring(0, 4).toUpperCase().replace(/[^A-Z]/g, 'X');
    const suffix = Math.floor(1000 + Math.random() * 9000); // 4 digit number
    return `${prefix}${suffix}`;
};

// Haversine formula for distance calculation (frontend based)
const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
};

const defaultGlobalConfig: GlobalConfig = {
    baseFare: 8.00,
    perKm: 3.00,
    stopFee: 5.00,
    waitingFeePerMin: 0.30, // Default 30 cents
    waitingGracePeriod: 3 // Default 3 minutes
};

const defaultDriverProfile: DriverProfile = {
    name: 'Conexão Driver',
    vehicle: { model: 'Toyota Corolla', plate: 'CON-2024', color: 'Prata' },
    pricing: { vipBaseFare: 15.00, vipPerKm: 5.00, vipStopFee: 10.00 },
    ip: 'N/A',
    vipCode: 'TEMP0000'
};

const App: React.FC = () => {
    const [currentScreen, setCurrentScreen] = useState<Screen>(Screen.Home);
    const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' | 'warning' } | null>(null);

    // Auth & User State
    const [users, setUsers] = useState<User[]>([]);
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    
    // Global Config State
    const [globalConfig, setGlobalConfig] = useState<GlobalConfig>(defaultGlobalConfig);

    // Modals
    const [isLocationModalOpen, setLocationModalOpen] = useState(false);
    const [isPassengerLocationModalOpen, setPassengerLocationModalOpen] = useState(false);
    const [isChatModalOpen, setChatModalOpen] = useState(false);
    const [isDriverConfigModalOpen, setDriverConfigModalOpen] = useState(false);
    const [isPassengerNameModalOpen, setPassengerNameModalOpen] = useState(false);
    const [isAdminPasswordModalOpen, setAdminPasswordModalOpen] = useState(false);
    
    // Driver State
    const [isDriverAvailable, setDriverAvailable] = useState(false);
    const [driverLocation, setDriverLocation] = useState<[number, number]>([-23.5505, -46.6333]);
    const [driverProfile, setDriverProfile] = useState<DriverProfile>(defaultDriverProfile);
    const [currentRide, setCurrentRide] = useState<Ride | null>(null);
    const [rideRequests, setRideRequests] = useState<RideRequest[]>([]);
    const [rideHistory, setRideHistory] = useState<Ride[]>([]);
    const [driverToPickupRoute, setDriverToPickupRoute] = useState<[number, number][] | null>(null);
    const [pickupToDestinationRoute, setPickupToDestinationRoute] = useState<[number, number][] | null>(null);

    // Passenger State
    const [rideEstimate, setRideEstimate] = useState<RideEstimate | null>(null);
    const [isRequestingRide, setIsRequestingRide] = useState(false);
    const [previewRoute, setPreviewRoute] = useState<[number, number][] | null>(null);
    const [pickupAddress, setPickupAddress] = useState('');
    const [destinationAddress, setDestinationAddress] = useState('');
    const [passengerProfile, setPassengerProfile] = useState<PassengerProfile>({ name: '', phone: '', ip: 'N/A' }); // For guests
    const [pendingRideRequest, setPendingRideRequest] = useState<{ pickup: string, destination: string, stops?: string[], vipCode?: string } | null>(null);
    const [passengerLocation, setPassengerLocation] = useState<[number, number] | null>(null);

    // Global State for Syncing
    const [activeRides, setActiveRides] = useState<Ride[]>([]);

    // State for ride estimation process
    const [isEstimating, setIsEstimating] = useState(false);

    // Chat State
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [chatUserType, setChatUserType] = useState<'driver' | 'passenger'>('driver');
    const [hasUnreadMessages, setHasUnreadMessages] = useState(false);

    // Sound Refs
    const arrivedSoundRef = useRef<HTMLAudioElement | null>(null);
    const finishedSoundRef = useRef<HTMLAudioElement | null>(null);

    // Initialize Audio
    useEffect(() => {
        try {
            arrivedSoundRef.current = new Audio(ARRIVED_SOUND);
            finishedSoundRef.current = new Audio(FINISHED_SOUND);
        } catch (e) {
            console.error("Audio initialization failed", e);
        }
    }, []);

    // Load data from local storage and DB on initial load
    useEffect(() => {
        const initData = async () => {
            try {
                // Try to sync from Database first
                const dbUsers = await database.getUsers();
                if (dbUsers && dbUsers.length > 0) {
                    setUsers(dbUsers);
                    localStorage.setItem('conexaoUsers', JSON.stringify(dbUsers)); // Keep fallback sync
                } else {
                    // Fallback to simple LS if DB empty
                    const savedUsers = localStorage.getItem('conexaoUsers');
                    if (savedUsers) {
                        const parsedUsers = JSON.parse(savedUsers);
                        setUsers(parsedUsers);
                        database.syncUsers(parsedUsers); // Sync simple LS to DB
                    }
                }

                const savedGlobalConfig = localStorage.getItem('conexaoGlobalConfig');
                if (savedGlobalConfig) {
                    setGlobalConfig(JSON.parse(savedGlobalConfig));
                }

                const savedHistory = localStorage.getItem('conexaoDriverHistory');
                if (savedHistory) {
                    const parsedHistory = JSON.parse(savedHistory) as Ride[];
                    const oneMonthAgo = new Date();
                    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
                    const recentHistory = parsedHistory.filter(ride => ride.completedDate && new Date(ride.completedDate) > oneMonthAgo);
                    setRideHistory(recentHistory);
                }
                const savedProfile = localStorage.getItem('conexaoDriverProfile');
                if (savedProfile) {
                    setDriverProfile(JSON.parse(savedProfile));
                }
                
                // Load active requests
                const savedRequests = localStorage.getItem('conexaoRideRequests');
                if (savedRequests) {
                    setRideRequests(JSON.parse(savedRequests));
                }

                // Load active rides (Global Sync)
                const savedActiveRides = localStorage.getItem('conexaoActiveRides');
                if (savedActiveRides) {
                    const rides = JSON.parse(savedActiveRides);
                    setActiveRides(rides);
                }

            } catch (error) {
                console.error("Failed to load data", error);
            }
        };
        initData();
    }, []);
    
    const showNotification = useCallback((message: string, type: 'success' | 'error' | 'warning') => {
        setNotification({ message, type });
        setTimeout(() => setNotification(null), 4000);
    }, []);

    // Sync users, requests AND ACTIVE RIDES across tabs
    useEffect(() => {
        const handleStorageChange = async (e: StorageEvent) => {
            if (e.key === 'conexaoUsers') {
                try {
                    const updatedUsers = JSON.parse(e.newValue || '[]');
                    setUsers(updatedUsers);
                    await database.syncUsers(updatedUsers); // Sync to DB
                } catch (err) {
                    console.error("Error syncing users", err);
                }
            }
            if (e.key === 'conexaoGlobalConfig') {
                try {
                    const updatedConfig = JSON.parse(e.newValue || '{}');
                    setGlobalConfig(updatedConfig);
                } catch (err) { console.error(err); }
            }
            if (e.key === 'conexaoRideRequests') {
                try {
                    const updatedRequests = JSON.parse(e.newValue || '[]');
                    setRideRequests(updatedRequests);
                } catch (err) {
                    console.error("Error syncing requests", err);
                }
            }
            // Listen for Accepted/Updated Rides
            if (e.key === 'conexaoActiveRides') {
                try {
                    const updatedRides = JSON.parse(e.newValue || '[]');
                    setActiveRides(updatedRides);
                } catch (err) {
                    console.error("Error syncing active rides", err);
                }
            }

            // CHAT SYNC LISTENER
            if (e.key === 'conexaoChat') {
                try {
                    const chatData = JSON.parse(e.newValue || '{}');
                    // Check if this chat update belongs to current ride
                    if (currentRide && chatData.rideId === currentRide.id) {
                        setChatMessages(chatData.messages);
                        
                        // Check for unread messages
                        if (!isChatModalOpen) {
                            const lastMsg = chatData.messages[chatData.messages.length - 1];
                            // Only notify if the sender is NOT me
                            if (lastMsg && lastMsg.sender !== chatUserType) {
                                setHasUnreadMessages(true);
                                showNotification("Nova mensagem no chat!", "warning");
                            }
                        }
                    }
                } catch (err) {
                    console.error("Error syncing chat", err);
                }
            }
        };

        window.addEventListener('storage', handleStorageChange);
        return () => {
            window.removeEventListener('storage', handleStorageChange);
        };
    }, [currentRide, isChatModalOpen, chatUserType, showNotification]);

    // Passenger Sync Logic: Watch Active Rides to see if mine was updated
    useEffect(() => {
        // CRITICAL FIX: Do not run this sync logic if I am a DRIVER. 
        if (currentUser && currentUser.role === 'driver') return;
        if (currentScreen === Screen.Driver) return;

        if (!currentUser && !passengerProfile.name) return;

        // Identifier for current user (phone or name)
        const myIdentifier = currentUser ? currentUser.phone : passengerProfile.phone;
        
        // Find a ride that belongs to me
        const myRide = activeRides.find(r => 
            (r.passengerPhone === myIdentifier || r.passengerName === (currentUser?.name || passengerProfile.name))
        );

        if (myRide) {
            // If found a ride, update local state
            if (!currentRide || currentRide.id !== myRide.id || currentRide.status !== myRide.status || currentRide.waitingTimeMs !== myRide.waitingTimeMs || currentRide.isTimerCounting !== myRide.isTimerCounting) {
                // Sound Logic for Passenger
                if (myRide.status === 'arrived' && currentRide?.status !== 'arrived') {
                    arrivedSoundRef.current?.play().catch(e => console.log("Audio play failed", e));
                    showNotification("Seu motorista chegou!", "success");
                }
                if (myRide.status === 'completed' && currentRide?.status !== 'completed') {
                    finishedSoundRef.current?.play().catch(e => console.log("Audio play failed", e));
                }

                setCurrentRide(myRide);
                
                if (myRide.status === 'accepted' && (!currentRide || currentRide.status !== 'accepted')) {
                     showNotification(`Motorista ${myRide.driverName} aceitou sua corrida!`, 'success');
                     setIsRequestingRide(false);
                     // Automatically set route for passenger to see destination
                     setPickupToDestinationRoute(myRide.routeWaypoints);
                }
                if (myRide.status === 'started') {
                    setChatModalOpen(false); // Auto close chat when trip starts
                }
                 if (myRide.status === 'cancelled') {
                    setCurrentRide(null);
                    setChatMessages([]);
                    setHasUnreadMessages(false);
                    setPickupToDestinationRoute(null);
                    showNotification("O motorista cancelou a corrida.", "error");
                    setIsRequestingRide(false); 
                }
            }
        } else {
             // Case where ride disappeared from activeRides (e.g. finished or cancelled by passenger)
             if (currentRide && currentRide.status !== 'completed') {
                 setCurrentRide(null);
             }
        }
    }, [activeRides, currentUser, passengerProfile, currentRide, showNotification, currentScreen]);

    // NEW: Driver Sync Logic - Watch for Passenger Confirmation or Updates
    useEffect(() => {
        if (currentUser && currentUser.role === 'driver' && currentRide) {
            const updatedRide = activeRides.find(r => r.id === currentRide.id);
            if (updatedRide && updatedRide.status !== currentRide.status) {
                // If status changed externally (e.g. waiting_confirmation -> accepted)
                setCurrentRide(updatedRide);
                
                if (currentRide.status === 'waiting_confirmation' && updatedRide.status === 'accepted') {
                    showNotification("Passageiro confirmou a corrida! Pode ir.", "success");
                    // Ensure route is visible
                    if (updatedRide.routeWaypoints) {
                        setPickupToDestinationRoute(updatedRide.routeWaypoints);
                    }
                }
            } else if (!updatedRide && currentRide.status === 'waiting_confirmation') {
                // If ride was premium and in waiting confirmation but removed from active rides (rejected by passenger)
                setCurrentRide(null);
                setDriverToPickupRoute(null);
                showNotification("Passageiro cancelou a corrida Premium.", "warning");
            }
        }
    }, [activeRides, currentUser, currentRide, showNotification]);

    // Auto-completion Logic (Forgotten Rides)
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            // Check all active rides
            const ridesToAutoFinish = activeRides.filter(ride => {
                if (ride.status === 'started' && ride.startedAt) {
                    const estimatedTimeMs = ride.estimate.time * 60 * 1000;
                    // If passed estimated time + 60 minutes
                    if (now - ride.startedAt > estimatedTimeMs + (60 * 60 * 1000)) {
                        return true;
                    }
                }
                return false;
            });

            if (ridesToAutoFinish.length > 0) {
                const updatedActiveRides = activeRides.filter(r => !ridesToAutoFinish.find(f => f.id === r.id));
                updateActiveRidesGlobal(updatedActiveRides);
                
                ridesToAutoFinish.forEach(r => {
                    database.addLog('WARN', `Corrida Auto-Finalizada (Timeout)`, { rideId: r.id });
                });
                
                if (currentRide && ridesToAutoFinish.find(r => r.id === currentRide.id)) {
                    setCurrentRide(null);
                    showNotification("Corrida finalizada automaticamente.", "warning");
                }
            }
        }, 60000); // Check every minute

        return () => clearInterval(interval);
    }, [activeRides, currentRide]);

    // Load chat history when currentRide is set
    useEffect(() => {
        if (currentRide) {
            const loadChat = async () => {
                const lsChat = localStorage.getItem('conexaoChat');
                if (lsChat) {
                    const parsed = JSON.parse(lsChat);
                    if (parsed.rideId === currentRide.id) {
                        setChatMessages(parsed.messages);
                        return;
                    }
                }
                const msgs = await database.getMessages(currentRide.id);
                setChatMessages(msgs);
            };
            loadChat();
            // Also set the route for map display
            if (currentRide.routeWaypoints) {
                setPickupToDestinationRoute(currentRide.routeWaypoints);
            }
        } else {
            setChatMessages([]);
            setHasUnreadMessages(false);
        }
    }, [currentRide?.id]);
    
    // Handle user status on tab close
    useEffect(() => {
        const handleBeforeUnload = () => {
            if (currentUser) {
                const currentUsersList = JSON.parse(localStorage.getItem('conexaoUsers') || '[]');
                const updatedUsers = currentUsersList.map((u: User) =>
                    u.id === currentUser.id ? { ...u, isOnline: false, isAvailable: false } : u
                );
                localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [currentUser]);

    // Update driver profile name/vip when current user changes
    useEffect(() => {
        if (currentUser && currentUser.role === 'driver') {
            setDriverProfile(prev => ({ 
                ...prev, 
                name: currentUser.name,
                vipCode: currentUser.vipCode || prev.vipCode,
                // Update profile with stored user settings if available
                pricing: currentUser.pricing || prev.pricing,
                vehicle: currentUser.vehicle || prev.vehicle
            }));
        }
    }, [currentUser]);

    // Helper to update Active Rides globally
    const updateActiveRidesGlobal = (updatedRides: Ride[]) => {
        setActiveRides(updatedRides);
        localStorage.setItem('conexaoActiveRides', JSON.stringify(updatedRides));
    };

    const handleArrivedAtPickup = (auto = false) => {
        if(currentRide && currentRide.status !== 'arrived') {
            const updatedRide: Ride = { 
                ...currentRide, 
                status: 'arrived', 
                arrivalTime: Date.now(),
                waitingTimeMs: 0,
                isTimerCounting: true
            };
            setCurrentRide(updatedRide);
            
            const updatedActiveRides = activeRides.map(r => r.id === updatedRide.id ? updatedRide : r);
            updateActiveRidesGlobal(updatedActiveRides);
            
            showNotification(auto ? "Chegada detectada automaticamente!" : "Você chegou ao local de embarque.", "success");
        }
    };

    // Real-time driver location tracking & AUTOMATED ARRIVAL
     useEffect(() => {
        let watchId: number;
        if (currentScreen === Screen.Driver && isDriverAvailable) {
            watchId = navigator.geolocation.watchPosition(
                (position) => {
                    const lat = position.coords.latitude;
                    const lon = position.coords.longitude;
                    setDriverLocation([lat, lon]);
                    
                    if (currentUser) {
                        setUsers(prevUsers => {
                            const updatedUsers = prevUsers.map(u => 
                                u.id === currentUser.id ? { ...u, location: { lat, lon } } : u
                            );
                            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
                            return updatedUsers;
                        });

                        // AUTOMATED ARRIVAL CHECK
                        if (currentRide && currentRide.status === 'accepted' && currentRide.pickupCoords) {
                            const dist = calculateDistance(lat, lon, currentRide.pickupCoords[0], currentRide.pickupCoords[1]);
                            // If closer than 0.05 km (50 meters)
                            if (dist < 0.05) {
                                handleArrivedAtPickup(true);
                            }
                        }
                    }
                },
                () => { /* handle error */ },
                { enableHighAccuracy: true }
            );
        }
        return () => {
            if (watchId) navigator.geolocation.clearWatch(watchId);
        };
    }, [currentScreen, isDriverAvailable, currentUser, currentRide]);

    // NEW: STRICT 20 METER WAITING TIMER LOGIC
    // Only runs for the DRIVER to be the source of truth, but updates global state for passenger to see
    useEffect(() => {
        let interval: any;
        if (currentUser && currentUser.role === 'driver' && currentRide && currentRide.status === 'arrived') {
            interval = setInterval(() => {
                const dist = calculateDistance(driverLocation[0], driverLocation[1], currentRide.pickupCoords[0], currentRide.pickupCoords[1]);
                
                // Radius strictly 20 meters (0.02 km)
                const isWithinRadius = dist <= 0.02;
                
                // We update state if counting changed OR if we need to increment time
                if (isWithinRadius) {
                    // Increment 1000ms
                    const newTimeMs = (currentRide.waitingTimeMs || 0) + 1000;
                    
                    const updatedRide = { ...currentRide, waitingTimeMs: newTimeMs, isTimerCounting: true };
                    setCurrentRide(updatedRide);
                    
                    // Sync globally
                    const updatedActiveRides = activeRides.map(r => r.id === updatedRide.id ? updatedRide : r);
                    updateActiveRidesGlobal(updatedActiveRides);
                } else {
                    // Just update status to paused if it was counting
                    if (currentRide.isTimerCounting) {
                         const updatedRide = { ...currentRide, isTimerCounting: false };
                         setCurrentRide(updatedRide);
                         const updatedActiveRides = activeRides.map(r => r.id === updatedRide.id ? updatedRide : r);
                         updateActiveRidesGlobal(updatedActiveRides);
                    }
                }

            }, 1000);
        }
        return () => clearInterval(interval);
    }, [currentUser, currentRide, driverLocation, activeRides]);

    // AUTH & NAVIGATION
    const handleNavigate = (screen: Screen) => {
        if (screen === Screen.Admin) {
            setAdminPasswordModalOpen(true);
        } else if (screen === Screen.Passenger) {
            if (!currentUser || currentUser.role === 'passenger') {
                if (!passengerLocation) setPassengerLocationModalOpen(true);
                else setCurrentScreen(screen);
            } else {
                 setCurrentScreen(screen); 
            }
        } else {
            setCurrentScreen(screen);
        }
    };

    const handleRegister = async (newUser: Omit<User, 'id'>) => {
        const existingUser = users.find(u => u.phone === newUser.phone);
        if (existingUser) {
            showNotification("Este telefone já está cadastrado.", 'error');
            return;
        }
        
        let userWithId = { ...newUser, id: Date.now() };
        if (newUser.role === 'driver') {
            userWithId = { 
                ...userWithId, 
                vipCode: generateVipCode(newUser.name),
                pricing: defaultDriverProfile.pricing,
                vehicle: defaultDriverProfile.vehicle
            };
        }

        const updatedUsers = [...users, userWithId];
        setUsers(updatedUsers);
        localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
        await database.saveUser(userWithId);
        
        showNotification("Cadastro realizado com sucesso! Faça o login.", 'success');
        setCurrentScreen(Screen.Login);
    };

    const handleLogin = async (phone: string, password: string) => {
        const latestUsersStr = localStorage.getItem('conexaoUsers');
        const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;

        const user = currentUsersList.find((u: User) => u.phone === phone && u.password === password);
        
        if (user) {
            let updatedUser = user;
            if (user.role === 'driver' && !user.vipCode) {
                updatedUser = { ...user, vipCode: generateVipCode(user.name) };
            }

            const updatedUsers = currentUsersList.map((u: User) =>
                u.id === updatedUser.id ? { ...updatedUser, isOnline: true, isAvailable: updatedUser.role === 'driver' ? false : undefined } : u
            );
            
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            await database.syncUsers(updatedUsers);
            
            setCurrentUser({ ...updatedUser, isOnline: true });
            showNotification(`Bem-vindo, ${updatedUser.name}!`, 'success');

            if (updatedUser.role === 'driver') {
                setLocationModalOpen(true);
            } else {
                if(!passengerLocation) setPassengerLocationModalOpen(true);
                else setCurrentScreen(Screen.Passenger);
            }
        } else {
            showNotification("Telefone ou senha inválidos.", 'error');
        }
    };
    
    const handleLogout = async () => {
         if (currentUser) {
            const latestUsersStr = localStorage.getItem('conexaoUsers');
            const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;

            const updatedUsers = currentUsersList.map((u: User) =>
                u.id === currentUser.id ? { ...u, isOnline: false, isAvailable: false } : u
            );
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            await database.syncUsers(updatedUsers);
        }
        setCurrentUser(null);
        setCurrentScreen(Screen.Home);
        resetPassengerState();
        setDriverAvailable(false);
        setCurrentRide(null);
        setRideRequests([]);
        showNotification("Você saiu da sua conta.", "success");
    };
    
    const handleAdminPasswordSubmit = (password: string) => {
        if (password === ADMIN_PASSWORD) {
            setAdminPasswordModalOpen(false);
            const savedUsers = localStorage.getItem('conexaoUsers');
            if (savedUsers) {
                setUsers(JSON.parse(savedUsers));
            }
            setCurrentScreen(Screen.Admin);
        } else {
            showNotification('Senha de administrador incorreta.', 'error');
        }
    };

    const handleUpdateGlobalConfig = (newConfig: GlobalConfig) => {
        setGlobalConfig(newConfig);
        localStorage.setItem('conexaoGlobalConfig', JSON.stringify(newConfig));
        showNotification("Preços globais atualizados!", "success");
    };

    const handleLocationPermission = async (granted: boolean) => {
        setLocationModalOpen(false);
        if (!currentUser) return;

        const ip = await getPublicIP();
        const updatedUser = { ...currentUser, ip: ip ?? 'N/A' };
        setCurrentUser(updatedUser);
        setDriverProfile(prev => ({...prev, ip: ip ?? 'N/A'}));

        if (!granted) {
            showNotification('Permissão de localização negada. Usando localização padrão.', 'warning');
            setDriverLocation([-23.5505, -46.6333]);
            setCurrentScreen(Screen.Driver);
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                setDriverLocation([position.coords.latitude, position.coords.longitude]);
                setCurrentScreen(Screen.Driver);
                showNotification('Localização obtida com sucesso.', 'success');
            },
            () => {
                 showNotification('Não foi possível obter a localização.', 'error');
                 setDriverLocation([-23.5505, -46.6333]);
                 setCurrentScreen(Screen.Driver);
            }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
    };
    
    const handleSetDriverAvailable = async (available: boolean) => {
        setDriverAvailable(available);
        if (currentUser && currentUser.role === 'driver') {
            const latestUsersStr = localStorage.getItem('conexaoUsers');
            const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;

            const updatedUsers = currentUsersList.map((u: User) =>
                u.id === currentUser.id ? { ...u, isAvailable: available, isOnline: true } : u
            );
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            await database.syncUsers(updatedUsers);
        }
    };

    const handlePassengerLocationPermission = async (granted: boolean) => {
        setPassengerLocationModalOpen(false);
        if (granted) {
            showNotification('Buscando sua localização...', 'success');
            navigator.geolocation.getCurrentPosition(
                async (position) => {
                    const coords: [number, number] = [position.coords.latitude, position.coords.longitude];
                    setPassengerLocation(coords);
                    const address = await reverseGeocode(coords[0], coords[1]);
                    setPickupAddress(address);
                    showNotification('Localização encontrada e definida como partida!', 'success');
                    setCurrentScreen(Screen.Passenger);
                },
                () => {
                     showNotification('Não foi possível obter a localização.', 'error');
                     setCurrentScreen(Screen.Passenger);
                }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
            );
        } else {
            showNotification('Permissão de localização negada.', 'warning');
            setCurrentScreen(Screen.Passenger);
        }
    };

    // RIDE LOGIC
    const resetPassengerState = () => {
        setIsRequestingRide(false);
        setRideEstimate(null);
        setPreviewRoute(null);
        setPickupAddress('');
        setDestinationAddress('');
    };

    const handleClearEstimate = () => {
        setRideEstimate(null);
        setPreviewRoute(null);
    };
    
    const geocodeAddress = async (address: string): Promise<[number, number] | null> => {
        try {
            // Using Accept-Language to get correct localized results
            const response = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1&countrycodes=br`, {
                headers: {
                    'Accept-Language': 'pt-BR'
                }
            });
            if (!response.ok) throw new Error('Serviço de mapas indisponível no momento (Limite de requisições).');
            const data = await response.json();
            if (data && data.length > 0) {
                return [parseFloat(data[0].lat), parseFloat(data[0].lon)];
            }
            return null;
        } catch (error) {
            console.error("Erro na geocodificação:", error);
            // Don't show critical notification for single fail, just return null
            return null;
        }
    };

    const reverseGeocode = async (lat: number, lon: number): Promise<string> => {
        try {
            const response = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`, {
                headers: {
                    'Accept-Language': 'pt-BR'
                }
            });
            if (!response.ok) throw new Error('Serviço de mapas ocupado.');
            const data = await response.json();
            return data.display_name || "Endereço não encontrado";
        } catch (error) {
            console.error("Erro na geocodificação reversa:", error);
            return "Localização no mapa";
        }
    };

    const generateRideEstimate = async (pickup: string, destination: string, stops: string[] = [], vipCode?: string) => {
        if (!pickup.trim() || !destination.trim()) {
            showNotification("Por favor, preencha os campos de partida e destino.", "error");
            return;
        }

        setIsEstimating(true);
        setPreviewRoute(null);

        try {
            const pickupCoords = await geocodeAddress(pickup);
            
            // Add slight delay to prevent rate limit on free API
            await new Promise(r => setTimeout(r, 1000));
            const destinationCoords = await geocodeAddress(destination);

            if (!pickupCoords || !destinationCoords) {
                throw new Error("Endereço não encontrado no mapa. Tente ser mais específico.");
            }
            
            // Validate stops and filter out empty ones
            const validStops = stops.filter(s => s.trim() !== '');
            const stopsCoords: [number, number][] = [];
            
            for (const stop of validStops) {
                await new Promise(r => setTimeout(r, 800)); // Rate limit protection
                const coord = await geocodeAddress(stop);
                if (coord) stopsCoords.push(coord);
            }

            // OSRM routing URL construction
            let coordsString = `${pickupCoords[1]},${pickupCoords[0]}`;
            stopsCoords.forEach(stop => {
                coordsString += `;${stop[1]},${stop[0]}`;
            });
            coordsString += `;${destinationCoords[1]},${destinationCoords[0]}`;

            const routeUrl = `https://router.project-osrm.org/route/v1/driving/${coordsString}?overview=full&geometries=geojson`;
            const routeResponse = await fetch(routeUrl);
            
            if (!routeResponse.ok) {
                 throw new Error("Não foi possível traçar a rota. O serviço pode estar sobrecarregado.");
            }
            
            const routeData = await routeResponse.json();
            
            if (!routeData.routes || routeData.routes.length === 0) throw new Error("Nenhuma rota encontrada entre os pontos.");

            const route = routeData.routes[0];
            const distanceKm = route.distance / 1000;
            const timeMin = Math.round(route.duration / 60);

            // Pricing Calculation
            let baseFare, perKm, stopFee;
            let approachCost = 0; // Cost for driver to reach pickup

            if (vipCode) {
                // Find driver with this code to use their pricing
                const driver = users.find(u => u.vipCode === vipCode && u.role === 'driver');
                if (driver && driver.pricing) {
                    baseFare = driver.pricing.vipBaseFare || globalConfig.baseFare;
                    perKm = driver.pricing.vipPerKm || globalConfig.perKm;
                    stopFee = driver.pricing.vipStopFee || globalConfig.stopFee;
                    showNotification("Preços VIP aplicados!", "success");
                } else {
                    showNotification("Código VIP não encontrado ou motorista sem tabela. Usando padrão.", "warning");
                    baseFare = globalConfig.baseFare;
                    perKm = globalConfig.perKm;
                    stopFee = globalConfig.stopFee;
                }
            } else {
                // Use Global Config
                baseFare = globalConfig.baseFare;
                perKm = globalConfig.perKm;
                stopFee = globalConfig.stopFee;

                // For Normal Rides, calculate approach distance from nearest available driver
                const availableDrivers = users.filter(u => u.role === 'driver' && u.isOnline && u.isAvailable && u.location);
                
                if (availableDrivers.length > 0) {
                    let minDistance = Infinity;
                    
                    availableDrivers.forEach(driver => {
                        if (driver.location) {
                            const dist = calculateDistance(driver.location.lat, driver.location.lon, pickupCoords[0], pickupCoords[1]);
                            if (dist < minDistance) minDistance = dist;
                        }
                    });

                    // Cap max approach distance calculation to avoid huge fees if only driver is far
                    const effectiveApproach = Math.min(minDistance, 10); // Cap at 10km for pricing
                    
                    // Add approach cost: Approach KM * Per KM Rate
                    approachCost = effectiveApproach * perKm;
                    
                    if (approachCost > 0) {
                        console.log(`Adding approach cost for ${effectiveApproach.toFixed(2)}km: R$ ${approachCost.toFixed(2)}`);
                    }
                }
            }

            let price: number;
            const MINIMUM_DISTANCE_KM = 2.5;
            
            if (distanceKm <= MINIMUM_DISTANCE_KM) {
                price = baseFare;
            } else {
                price = distanceKm * perKm;
                if (price < baseFare) price = baseFare;
            }
            
            // Add stop fees
            price += (validStops.length * stopFee);

            // Add approach cost (for normal rides)
            price += approachCost;

            // Convert GeoJSON coordinates (Lon, Lat) to Leaflet (Lat, Lon)
            const waypoints = route.geometry.coordinates.map((coord: [number, number]) => [coord[1], coord[0]]);

            const estimate: RideEstimate = {
                distance: distanceKm,
                time: timeMin,
                price: price,
                total: price,
                pickupCoords: { lat: pickupCoords[0], lon: pickupCoords[1] },
                destinationCoords: { lat: destinationCoords[0], lon: destinationCoords[1] },
                routeWaypoints: waypoints.map(wp => ({ lat: wp[0], lon: wp[1] })),
                stopsCount: validStops.length,
                stopsCoords: stopsCoords.map(c => ({ lat: c[0], lon: c[1] }))
            };

            setRideEstimate(estimate);
            setPreviewRoute(waypoints);
            showNotification("Estimativa calculada com sucesso.", "success");

        } catch (error) {
            console.error("Error generating ride estimate:", error);
            const errorMessage = error instanceof Error ? error.message : "Erro ao calcular estimativa.";
            showNotification(errorMessage, "error");
            setRideEstimate(null);
        } finally {
            setIsEstimating(false);
        }
    };
    
    // Updated to return the waypoints directly instead of just setting state, useful for approach calculation
    const fetchDriverToPickupRoute = async (start: [number, number], end: [number, number]): Promise<[number, number][] | null> => {
        try {
            const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${start[1]},${start[0]};${end[1]},${end[0]}?overview=full&geometries=geojson`);
            if (!response.ok) throw new Error('A resposta da rede não foi boa');
            const data = await response.json();

            if (data.routes && data.routes.length > 0) {
                const waypoints = data.routes[0].geometry.coordinates.map((coord: [number, number]) => [coord[1], coord[0]]);
                setDriverToPickupRoute(waypoints);
                return waypoints;
            }
            return null;
        } catch (error) {
            console.error("Error fetching driver to pickup route:", error);
            return null;
        }
    };

    const createRideRequest = (pickup: string, destination: string, stops: string[], passenger: (User | PassengerProfile) & { id?: number }, vipCode?: string) => {
        if (!rideEstimate) return;
        setIsRequestingRide(true);
        setPreviewRoute(null);
        
        let validVipCode = vipCode;
        if (vipCode) {
            const driverExists = users.find(u => u.vipCode === vipCode);
            if (!driverExists) {
                validVipCode = undefined;
            }
        }

        setTimeout(() => {
            const newRequest: RideRequest = {
                id: Date.now(),
                passengerId: passenger.id || 0,
                passengerName: passenger.name,
                passengerPhone: passenger.phone,
                pickup,
                destination,
                stops,
                estimate: rideEstimate,
                pickupCoords: [rideEstimate.pickupCoords.lat, rideEstimate.pickupCoords.lon],
                destinationCoords: [rideEstimate.destinationCoords.lat, rideEstimate.destinationCoords.lon],
                stopsCoords: rideEstimate.stopsCoords ? rideEstimate.stopsCoords.map(s => [s.lat, s.lon]) : [],
                routeWaypoints: formatWaypoints(rideEstimate.routeWaypoints),
                passengerIP: passenger.ip,
                vipCode: validVipCode,
                rejectedBy: [] 
            };
            
            setRideRequests(prev => {
                const updated = [...prev, newRequest];
                localStorage.setItem('conexaoRideRequests', JSON.stringify(updated));
                return updated;
            });
            
            database.addLog('TRAFFIC', `Solicitação de Corrida [ID:${newRequest.id}]`, { passenger: passenger.name, val: newRequest.estimate.total, vip: !!validVipCode });

            showNotification("Solicitação enviada! Aguardando motorista...", "success");
        }, 1000);
    };

    const handleRequestRide = async (pickup: string, destination: string, stops: string[], vipCode?: string) => {
        const anyDriverOnline = users.some(u => u.role === 'driver' && u.isOnline && u.isAvailable);
        
        if (!anyDriverOnline) {
            showNotification("Nenhum motorista online no momento.", "error");
            return;
        }

        if (currentUser) {
            const ip = await getPublicIP();
            const updatedUser = { ...currentUser, ip: ip ?? currentUser.ip };
            if (ip) setCurrentUser(updatedUser);
            createRideRequest(pickup, destination, stops, updatedUser, vipCode);
        } else {
            setPendingRideRequest({ pickup, destination, stops, vipCode });
            setPassengerNameModalOpen(true);
        }
    };

    const handlePassengerNameSubmit = async (profile: PassengerProfile) => {
        setPassengerNameModalOpen(false);
        
        if (currentUser) {
            const updatedUser = { ...currentUser, name: profile.name, phone: profile.phone };
            setCurrentUser(updatedUser);
            const latestUsersStr = localStorage.getItem('conexaoUsers');
            const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;
            const updatedUsers = currentUsersList.map((u: User) => u.id === updatedUser.id ? updatedUser : u);
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            await database.saveUser(updatedUser);
            showNotification("Perfil atualizado!", "success");
        } else {
            const ip = await getPublicIP();
            
            const guestUser: Omit<User, 'id'> = {
                name: profile.name,
                phone: profile.phone,
                password: profile.password!,
                role: 'passenger',
                ip: ip ?? 'N/A',
            };
            
            const latestUsersStr = localStorage.getItem('conexaoUsers');
            const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;

            const existingUser = currentUsersList.find((u: User) => u.phone === guestUser.phone);
            if(existingUser) {
                showNotification("Este telefone já está em uso. Por favor, faça login.", "error");
                setPendingRideRequest(null);
                setCurrentScreen(Screen.Login);
                return;
            }

            const userWithId = { ...guestUser, id: Date.now(), isOnline: true };
            const updatedUsers = [...currentUsersList, userWithId];
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
            await database.saveUser(userWithId);
            
            setCurrentUser(userWithId);
            
            showNotification("Conta rápida criada! Solicitando corrida...", "success");

            if (pendingRideRequest) {
                createRideRequest(pendingRideRequest.pickup, pendingRideRequest.destination, pendingRideRequest.stops || [], userWithId, pendingRideRequest.vipCode);
                setPendingRideRequest(null);
            }
        }
    };

    const handleAcceptRide = (rideId: number) => {
        const latestRequestsStr = localStorage.getItem('conexaoRideRequests');
        const latestRequests: RideRequest[] = latestRequestsStr ? JSON.parse(latestRequestsStr) : [];
        
        const request = latestRequests.find(r => r.id === rideId);
        
        if (!request) {
            showNotification("Esta corrida já foi aceita por outro motorista ou cancelada.", "error");
            setRideRequests(latestRequests);
            return;
        }
        
        // Steal logic check
        const existingRideIndex = activeRides.findIndex(r => r.passengerName === request.passengerName && (r.status === 'accepted' || r.status === 'arrived'));
        let ridesToUpdate = [...activeRides];
        
        if (existingRideIndex !== -1) {
            database.addLog('WARN', `Corrida realocada de outro motorista para ${driverProfile.name}`, { rideId });
        }

        if (!currentRide) {
            // Se for Premium, o status inicial é 'waiting_confirmation'
            const initialStatus = request.isPremium ? 'waiting_confirmation' : 'accepted';

            const ride: Ride = {
                id: request.id,
                passengerName: request.passengerName,
                passengerPhone: request.passengerPhone,
                pickup: request.pickup,
                destination: request.destination,
                stops: request.stops,
                stopsCoords: request.stopsCoords, // Pass stop coords
                estimate: request.estimate,
                status: initialStatus,
                acceptedAt: Date.now(),
                pickupCoords: request.pickupCoords,
                destinationCoords: request.destinationCoords,
                driverName: driverProfile.name,
                driverVehicle: `${driverProfile.vehicle.model} (${driverProfile.vehicle.plate})`,
                routeWaypoints: request.routeWaypoints,
                passengerIP: request.passengerIP,
                driverIP: currentUser?.ip,
                isVipRide: !!request.vipCode,
                isPremium: request.isPremium,
                waitingTimeMs: 0
            };
            setCurrentRide(ride);
            
            // Update Global Active Rides
            ridesToUpdate = ridesToUpdate.filter(r => r.passengerName !== request.passengerName);
            ridesToUpdate.push(ride);
            
            updateActiveRidesGlobal(ridesToUpdate);

            // Fetch approach route immediately (even if waiting confirmation, useful context)
            fetchDriverToPickupRoute(driverLocation, ride.pickupCoords);
            
            // CRITICAL: Ensure route is set immediately for the map visibility in DriverScreen
            if (ride.routeWaypoints && ride.routeWaypoints.length > 0) {
                setPickupToDestinationRoute(ride.routeWaypoints);
            }
            
            // Remove request GLOBALLY
            const updatedRequests = latestRequests.filter(r => r.id !== rideId);
            setRideRequests(updatedRequests);
            localStorage.setItem('conexaoRideRequests', JSON.stringify(updatedRequests));
            
            database.addLog('TRAFFIC', `Corrida Aceita por ${driverProfile.name} (Status: ${initialStatus})`, { rideId: ride.id });
            
            setIsRequestingRide(false);

            if (initialStatus === 'waiting_confirmation') {
                showNotification("Aguardando confirmação do passageiro para Corrida Premium...", "warning");
            }
        }
    };
    
    const handlePassengerConfirmPremium = () => {
        if (currentRide && currentRide.status === 'waiting_confirmation') {
            const updatedRide: Ride = { ...currentRide, status: 'accepted' };
            setCurrentRide(updatedRide);
            
            const updatedActiveRides = activeRides.map(r => r.id === updatedRide.id ? updatedRide : r);
            updateActiveRidesGlobal(updatedActiveRides);
            
             // Ensure route is visible
            if (updatedRide.routeWaypoints && updatedRide.routeWaypoints.length > 0) {
                setPickupToDestinationRoute(updatedRide.routeWaypoints);
            }

            showNotification("Motorista confirmado! Ele está a caminho.", "success");
        }
    };

    const handleRejectRide = (rideId: number) => {
        const latestRequestsStr = localStorage.getItem('conexaoRideRequests');
        const latestRequests: RideRequest[] = latestRequestsStr ? JSON.parse(latestRequestsStr) : [];
        const request = latestRequests.find(r => r.id === rideId);
        
        if (!request) {
             setRideRequests(latestRequests);
             return;
        }

        if (request.vipCode) {
            // VIP REJECTION LOGIC: Convert to Premium
            const updatedRequests = latestRequests.map(r => 
                r.id === rideId ? { 
                    ...r, 
                    vipCode: undefined, // Remove VIP exclusivity
                    isPremium: true,    // Mark as premium for others
                    rejectedBy: []      // Clear rejections so it appears for everyone immediately
                } : r
            );
            setRideRequests(updatedRequests);
            localStorage.setItem('conexaoRideRequests', JSON.stringify(updatedRequests));
            
            showNotification("Corrida VIP liberada para outros motoristas como Premium.", "warning");
        } else {
            // Standard Rejection
            const rejectionEntry = { driverId: currentUser?.id || 0, timestamp: Date.now() };
            const updatedRequests = latestRequests.map(r => 
                r.id === rideId ? {
                     ...r,
                     rejectedBy: [...(r.rejectedBy || []), rejectionEntry]
                } : r
            );
            setRideRequests(updatedRequests);
            localStorage.setItem('conexaoRideRequests', JSON.stringify(updatedRequests));
            
            showNotification("Solicitação recusada. Ela voltará em 2 minutos.", "warning");
        }
    };

    const handleStartTrip = () => {
        if(currentRide?.status === 'arrived') {
            const startTime = Date.now();
            
            // Calculate Waiting Fee based on ACCUMULATED TIME (waitingTimeMs)
            let waitingFee = 0;
            let waitingTimeMin = 0;
            
            if (currentRide.waitingTimeMs) {
                const totalMinutes = Math.floor(currentRide.waitingTimeMs / 60000);
                const billableMinutes = Math.max(0, totalMinutes - globalConfig.waitingGracePeriod);
                
                if (billableMinutes > 0) {
                    waitingFee = billableMinutes * globalConfig.waitingFeePerMin;
                    waitingTimeMin = billableMinutes;
                }
            }

            const updatedRide: Ride = { 
                ...currentRide, 
                status: 'started', 
                startedAt: startTime,
                waitingFee: waitingFee,
                waitingTime: waitingTimeMin,
                // Update estimate total to reflect the fee
                estimate: {
                    ...currentRide.estimate,
                    total: currentRide.estimate.total + waitingFee
                },
                isTimerCounting: false // Stop timer
            };
            setCurrentRide(updatedRide);
            
            setChatModalOpen(false);
            setHasUnreadMessages(false);

            const updatedActiveRides = activeRides.map(r => r.id === updatedRide.id ? updatedRide : r);
            updateActiveRidesGlobal(updatedActiveRides);

            if (waitingFee > 0) {
                showNotification(`Taxa de espera adicionada: R$ ${waitingFee.toFixed(2)} (${waitingTimeMin} min extras)`, "warning");
            } else {
                showNotification("Corrida iniciada! Boa viagem.", "success");
            }
        }
    };

    const handleCompleteRide = async (rating: number) => {
        if (currentRide) {
            const completedRide: Ride = { 
                ...currentRide, 
                status: 'completed', 
                completedDate: new Date().toISOString(),
                passengerRating: rating,
            };
            const newHistory = [...rideHistory, completedRide];
            setRideHistory(newHistory);
            localStorage.setItem('conexaoDriverHistory', JSON.stringify(newHistory));
            
            const updatedActiveRides = activeRides.map(r => r.id === completedRide.id ? completedRide : r);
            updateActiveRidesGlobal(updatedActiveRides);

            database.addLog('INFO', `Corrida Finalizada`, { val: completedRide.estimate.total, rating });

            setCurrentRide(null);
            setChatMessages([]);
            setHasUnreadMessages(false);
            setDriverToPickupRoute(null);
            setPickupToDestinationRoute(null);
            showNotification("Corrida finalizada com sucesso!", "success");
        }
    };
    
    const handlePassengerClearCompletedRide = async (rating?: number) => {
        if (currentRide) {
            if (rating) {
                const driverName = currentRide.driverName;
                const latestUsersStr = localStorage.getItem('conexaoUsers');
                const currentUsersList = latestUsersStr ? JSON.parse(latestUsersStr) : users;
                
                const updatedUsersList = currentUsersList.map((u: User) => {
                    if (u.role === 'driver' && u.name === driverName) {
                        const currentTotal = u.totalRatings || 0;
                        const currentRating = u.rating || 5;
                        const newTotal = currentTotal + 1;
                        const newAverage = ((currentRating * currentTotal) + rating) / newTotal;
                        return { ...u, rating: newAverage, totalRatings: newTotal };
                    }
                    return u;
                });

                setUsers(updatedUsersList);
                localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsersList));
                await database.syncUsers(updatedUsersList);
            }

            const updatedActiveRides = activeRides.filter(r => r.id !== currentRide.id);
            updateActiveRidesGlobal(updatedActiveRides);
        }
        
        setCurrentRide(null);
        setChatMessages([]);
        setHasUnreadMessages(false);
        setPreviewRoute(null);
        setRideEstimate(null);
        showNotification("Obrigado por viajar conosco!", "success");
    }

    const handleCancelRide = () => {
        if (currentRide) {
             database.addLog('WARN', `Corrida Cancelada`, { rideId: currentRide.id });
             const updatedActiveRides = activeRides.filter(r => r.id !== currentRide.id);
             updateActiveRidesGlobal(updatedActiveRides);
        } else if (isRequestingRide) {
             // If passenger cancelling while waiting
             const latestRequestsStr = localStorage.getItem('conexaoRideRequests');
             const latestRequests: RideRequest[] = latestRequestsStr ? JSON.parse(latestRequestsStr) : [];
             const myRequest = latestRequests.find(r => r.passengerName === (currentUser?.name || passengerProfile.name));
             if (myRequest) {
                  const updatedRequests = latestRequests.filter(r => r.id !== myRequest.id);
                  setRideRequests(updatedRequests);
                  localStorage.setItem('conexaoRideRequests', JSON.stringify(updatedRequests));
             }
        }

        showNotification("A corrida foi cancelada.", "warning");
        setCurrentRide(null);
        setChatMessages([]);
        setHasUnreadMessages(false);
        setDriverToPickupRoute(null);
        setPickupToDestinationRoute(null);
        
        if (currentUser?.role === 'passenger' || (!currentUser && passengerProfile.name)) {
            resetPassengerState();
        }
    };

    const handleOpenPassengerConfig = () => {
        setPassengerNameModalOpen(true);
    };

    const handleOpenChat = (userType: 'driver' | 'passenger') => {
        setChatUserType(userType);
        setChatModalOpen(true);
        setHasUnreadMessages(false);
    };

    const handleSendMessage = async (text: string) => {
        if (!currentRide) return;

        const newMessage: ChatMessage = {
            sender: chatUserType,
            text,
            timestamp: Date.now()
        };
        
        const updatedMessages = [...chatMessages, newMessage];
        setChatMessages(updatedMessages);
        
        await database.saveMessage(currentRide.id, newMessage);

        const chatData = { rideId: currentRide.id, messages: updatedMessages };
        localStorage.setItem('conexaoChat', JSON.stringify(chatData));
    };
    
    const handleCenterMap = () => {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const newLocation: [number, number] = [position.coords.latitude, position.coords.longitude];
                if (currentScreen === Screen.Driver) {
                    setDriverLocation(newLocation);
                } else if (currentScreen === Screen.Passenger) {
                    setPassengerLocation(newLocation);
                    if (currentUser) {
                        const updatedUser = { ...currentUser, location: { lat: newLocation[0], lon: newLocation[1] } };
                        setCurrentUser(updatedUser);
                    }
                }
                showNotification("Localização atualizada.", "success");
            },
            () => {
                showNotification("Não foi possível obter sua localização.", "error");
            },
            { enableHighAccuracy: true }
        );
    };

    const handleSaveDriverConfig = (profile: DriverProfile) => {
        setDriverProfile(profile);
        localStorage.setItem('conexaoDriverProfile', JSON.stringify(profile));
        
        if (currentUser && currentUser.role === 'driver') {
            // Update user profile with new pricing settings
            const updatedUser = { ...currentUser, pricing: profile.pricing, vehicle: profile.vehicle };
            setCurrentUser(updatedUser);
            const updatedUsers = users.map(u => u.id === currentUser.id ? updatedUser : u);
            setUsers(updatedUsers);
            localStorage.setItem('conexaoUsers', JSON.stringify(updatedUsers));
        }

        setDriverConfigModalOpen(false);
        showNotification("Configurações salvas com sucesso!", "success");
    };

    useEffect(() => {
        if (currentRide?.status === 'accepted') {
            setIsRequestingRide(false);
        }
    }, [currentRide]);

    const renderScreen = () => {
        switch (currentScreen) {
            case Screen.Login:
                return <LoginScreen onLogin={handleLogin} onNavigate={handleNavigate} />;
            case Screen.Register:
                return <RegisterScreen onRegister={handleRegister} onNavigate={handleNavigate} />;
            case Screen.Admin:
                return <AdminScreen users={users} onLogout={handleLogout} globalConfig={globalConfig} onUpdateGlobalConfig={handleUpdateGlobalConfig} />;
            case Screen.Server:
                return <ServerScreen users={users} requests={rideRequests} onNavigateHome={() => setCurrentScreen(Screen.Home)} />;
            case Screen.Driver:
                if (!currentUser || currentUser.role !== 'driver') {
                    return <HomeScreen onNavigate={handleNavigate} />;
                }
                return (
                    <DriverScreen
                        isAvailable={isDriverAvailable}
                        onSetAvailable={handleSetDriverAvailable}
                        driverLocation={driverLocation}
                        currentRide={currentRide}
                        rideRequests={rideRequests}
                        onAcceptRide={handleAcceptRide}
                        onRejectRide={handleRejectRide}
                        onCompleteRide={handleCompleteRide}
                        onLogout={handleLogout}
                        showNotification={showNotification}
                        rideHistory={rideHistory}
                        onOpenChat={() => handleOpenChat('driver')}
                        onArriveAtPickup={handleArrivedAtPickup}
                        onStartTrip={handleStartTrip}
                        onCancelRide={handleCancelRide}
                        driverToPickupRoute={driverToPickupRoute}
                        pickupToDestinationRoute={pickupToDestinationRoute}
                        onCenterMap={handleCenterMap}
                        onOpenConfig={() => setDriverConfigModalOpen(true)}
                        driverProfile={driverProfile}
                        hasUnreadMessages={hasUnreadMessages}
                        currentUserId={currentUser.id}
                        fetchDriverToPickupRoute={fetchDriverToPickupRoute}
                    />
                );
            case Screen.Passenger:
                const effectivePassengerProfile: PassengerProfile = currentUser ? 
                    { name: currentUser.name, phone: currentUser.phone, ip: currentUser.ip } :
                    passengerProfile;
                return (
                    <PassengerScreen
                        driverLocation={driverLocation}
                        isDriverAvailable={isDriverAvailable}
                        onGoHome={currentUser ? handleLogout : () => {
                            setCurrentScreen(Screen.Home);
                            resetPassengerState();
                        }}
                        isLoggedIn={!!currentUser}
                        onGenerateEstimate={generateRideEstimate}
                        estimate={rideEstimate}
                        isEstimating={isEstimating}
                        isRequestingRide={isRequestingRide}
                        onRequestRide={handleRequestRide}
                        onCancelRequest={handleCancelRide}
                        activeRide={currentRide}
                        onOpenChat={() => handleOpenChat('passenger')}
                        onCancelRide={handleCancelRide}
                        onClearEstimate={handleClearEstimate}
                        route={currentRide ? (currentRide.status === 'accepted' || currentRide.status === 'arrived' ? driverToPickupRoute : pickupToDestinationRoute) : previewRoute}
                        onCenterMap={handleCenterMap}
                        pickupAddress={pickupAddress}
                        setPickupAddress={setPickupAddress}
                        destinationAddress={destinationAddress}
                        setDestinationAddress={setDestinationAddress}
                        onOpenConfig={handleOpenPassengerConfig}
                        reverseGeocode={reverseGeocode}
                        geocodeAddress={geocodeAddress}
                        passengerProfile={effectivePassengerProfile}
                        userLocation={passengerLocation}
                        users={users}
                        onClearCompletedRide={handlePassengerClearCompletedRide}
                        hasUnreadMessages={hasUnreadMessages}
                        rideRequests={rideRequests}
                        onConfirmPremium={handlePassengerConfirmPremium}
                    />
                );
            default:
                return <HomeScreen onNavigate={handleNavigate} />;
        }
    };

    return (
        <div className="bg-transparent max-w-md mx-auto min-h-screen text-gray-100 font-sans relative overflow-hidden">
            {renderScreen()}
            <AdminPasswordModal 
                isOpen={isAdminPasswordModalOpen}
                onClose={() => setAdminPasswordModalOpen(false)}
                onSubmit={handleAdminPasswordSubmit}
            />
            <LocationModal
                isOpen={isLocationModalOpen || isPassengerLocationModalOpen}
                onPermission={isLocationModalOpen ? handleLocationPermission : handlePassengerLocationPermission}
                purpose={isLocationModalOpen ? 'driver' : 'passenger'}
            />
            <ChatModal
                isOpen={isChatModalOpen}
                onClose={() => {
                    setChatModalOpen(false);
                    setHasUnreadMessages(false);
                }}
                messages={chatMessages}
                onSendMessage={handleSendMessage}
                currentUser={chatUserType}
            />
            <DriverConfigModal
                isOpen={isDriverConfigModalOpen}
                onClose={() => setDriverConfigModalOpen(false)}
                onSave={handleSaveDriverConfig}
                currentProfile={driverProfile}
            />
             <PassengerNameModal
                isOpen={isPassengerNameModalOpen}
                onClose={() => {
                    setPassengerNameModalOpen(false);
                    setPendingRideRequest(null);
                }}
                onSubmit={handlePassengerNameSubmit}
                currentProfile={currentUser ? {name: currentUser.name, phone: currentUser.phone} : passengerProfile}
                isGuest={!currentUser}
            />
            {notification && <Notification message={notification.message} type={notification.type} />}
        </div>
    );
};

export default App;
